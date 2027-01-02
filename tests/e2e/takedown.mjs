// Run against the emulator preview with Auth and Firestore emulators running.
// A harmful take-down leaves signed-in pages at once and raises a bell notice,
// without a rebuild; the Liked list, profiles and the bell also see items that
// are newer than the catalog.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { termsSaved } from './signedIn.mjs'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'
const shots = process.env.AGENTLEMON_SHOTS || ''
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const db = getFirestore(app)
const accounts = getAuth(app)
const [bad, saved] = JSON.parse(readFileSync('dist/skills.json', 'utf8')).skills
const catalog = JSON.parse(readFileSync('dist/catalog.json', 'utf8'))
const agent = Array.isArray(catalog) ? catalog[0] : catalog.agents[0]
const full = (skill) =>
  JSON.parse(
    readFileSync(`dist/skills/${skill.id}/${skill.version}.json`, 'utf8'),
  )

for (const width of [1440, 375]) {
  test(`Take-down and newer items without a rebuild, ${width}px`, async (t) => {
    const browser = await chromium.launch()
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const handle = `reader-${stamp}`
    const fresh = `fresh-skill-${stamp}`
    const mine = `my-copy-${stamp}`
    const now = new Date().toISOString()
    const { uid } = await accounts.createUser({
      email: `${handle}@example.com`,
      password: 'a-practice-password',
      emailVerified: true,
    })
    await db.doc(`users/${uid}`).set({
      uid,
      handle,
      display_name: handle,
      photo_url: null,
      created_at: Timestamp.now(),
    })
    await db.doc(`handles/${handle}`).set({ uid })
    const stats = { updated_at: now, thumbs_up: 0, thumbs_down: 0 }
    // Published after the catalog was built.
    await db.doc(`skills/${fresh}`).set({
      ...full(bad),
      id: fresh,
      name: fresh,
      title: `Live ${fresh}`,
      description: 'Published after the build.',
      author: { uid, name: handle, handle, verified: false },
      files: [
        {
          path: 'SKILL.md',
          kind: 'instructions',
          content: `---\nname: ${fresh}\ndescription: Published after the build.\n---\n\n# Fresh\n`,
        },
      ],
      owner_uid: uid,
      review_status: 'approved',
      visibility: 'public',
      stats,
    })
    // The original of my saved copy gets a new version.
    await db.doc(`skills/${saved.id}`).set({
      ...full(saved),
      version: '9.0.0',
      owner_uid: saved.author.uid,
      review_status: 'approved',
      stats,
    })
    await db.doc(`skills/${mine}`).set({
      ...full(saved),
      id: mine,
      owner_uid: uid,
      author: { uid, name: handle, handle, verified: false },
      visibility: 'private',
      review_status: 'pending',
      stats,
    })
    await db.doc(`users/${uid}/private/saved_copies`).set({
      saved_copies_schema_version: 1,
      updated_at: now,
      copies: {
        [`skill:${mine}`]: {
          source: `skill:${saved.id}`,
          version: saved.version,
          name: saved.name,
          author: saved.author.handle,
          follow: true,
          saved_at: now,
        },
      },
    })
    await db.doc(`liked/${uid}`).set({
      items: [`skill:${bad.id}`, `skill:${fresh}`],
      visibility: 'public',
      updated_at: Timestamp.now(),
    })
    await db.doc(`skills/${bad.id}`).delete()
    await db.doc('pulled_items/current').set({ keys: [], updated_at: now })

    const viewport = { width, height: 900 }
    const context = await browser.newContext({ viewport })
    const open = async (path, from = context) => {
      const page = await from.newPage()
      await page.addInitScript(() =>
        localStorage.setItem('agentlemon.firstVisit.seen', '1'),
      )
      await page.goto(`${preview}${path}`)
      return page
    }
    const shot = async (page, name) => {
      if (shots)
        await page.screenshot({ path: `${shots}/${name}-${width}.png` })
    }
    const signIn = await open('/skills/new')
    await signIn.locator('input[type=email]').fill(`${handle}@example.com`)
    await signIn.locator('input[type=password]').fill('a-practice-password')
    await signIn.getByRole('checkbox').check()
    await signIn.locator('button[type=submit]').click()
    await signIn.locator('input[type=email]').waitFor({ state: 'detached' })
    await termsSaved(signIn)
    await signIn.close()

    // Before the take-down: the liked list has both, newer one included.
    let page = await open('/me?show=saved')
    await page.getByRole('link', { name: fresh }).waitFor()
    await page.getByRole('link', { name: bad.name }).first().waitFor()
    // The bell sees the newer version without a rebuild.
    await page.getByRole('button', { name: /^Updates,/ }).click()
    await page.getByText('v9.0.0').waitFor()
    await shot(page, '1-bell-new-version')
    await page.close()

    await db
      .doc('pulled_items/current')
      .set({ keys: [`skill:${bad.id}`], updated_at: new Date().toISOString() })

    page = await open('/me?show=saved')
    await page.getByRole('link', { name: fresh }).waitFor()
    await page.waitForTimeout(1500)
    assert.equal(await page.getByRole('link', { name: bad.name }).count(), 0)
    await shot(page, '2-liked-after')
    await page.getByRole('button', { name: /^Updates,/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Updates' })
    await dialog
      .getByText('You liked this. It was removed as harmful.')
      .waitFor()
    await dialog.getByText('delete it there too').waitFor()
    await shot(page, '3-bell-removed')
    await dialog
      .getByRole('listitem')
      .filter({ hasText: 'removed as harmful' })
      .getByRole('button', { name: 'Dismiss' })
      .click()
    await page.reload()
    await page.getByRole('button', { name: /^Updates,/ }).click()
    await page.getByText('v9.0.0').waitFor()
    await page.waitForTimeout(1500)
    assert.equal(await page.getByText('It was removed as harmful.').count(), 0)
    await page.close()

    // Released (the list is now empty), seen, then taken down again: it alerts.
    await db
      .doc('pulled_items/current')
      .set({ keys: [], updated_at: new Date().toISOString() })
    page = await open('/me')
    await page.getByRole('button', { name: /^Updates,/ }).click()
    await page.getByText('v9.0.0').waitFor()
    await page.waitForTimeout(1500)
    await page.close()
    await db
      .doc('pulled_items/current')
      .set({ keys: [`skill:${bad.id}`], updated_at: new Date().toISOString() })
    page = await open('/me')
    await page.getByRole('button', { name: /^Updates,/ }).click()
    await page.getByText('You liked this. It was removed as harmful.').waitFor()
    await page.close()

    page = await open(`/skills/${bad.id}`)
    await page.getByRole('heading', { name: 'Skill removed' }).waitFor()
    await shot(page, '4-item-page')
    await page.close()

    page = await open('/skills')
    await page.getByText(`Live ${fresh}`).first().waitFor()
    await page.waitForTimeout(1500)
    assert.equal(await page.locator(`a[href="/skills/${bad.id}"]`).count(), 0)
    await page.close()

    // A profile shows the newer skill, and no removed item on its Liked tab.
    page = await open(`/u/${handle}`)
    await page.getByRole('tab', { name: /Skills/ }).click()
    await page.getByText(`Live ${fresh}`).first().waitFor()
    await shot(page, '5-profile')
    await page.close()

    // An admin approves a corrected copy without typing UNLOCK: it shows again.
    await db.doc(`skills/${bad.id}`).set({
      ...full(bad),
      owner_uid: bad.author.uid,
      review_status: 'approved',
      stats: { ...stats, updated_at: new Date().toISOString() },
    })
    page = await open(`/skills/${bad.id}`)
    await page.waitForTimeout(3000)
    await page.getByText(`· v${bad.version}`).waitFor()
    assert.equal(
      await page.getByRole('heading', { name: 'Skill removed' }).count(),
      0,
    )
    await page.close()

    // A later take-down of something else must not mark the corrected item
    // removed again, even though it changes the list's date.
    await db.doc('pulled_items/current').set({
      keys: [`skill:${bad.id}`, `skill:${saved.id}`],
      updated_at: new Date().toISOString(),
    })
    await db.doc(`skills/${bad.id}`).update({
      'stats.updated_at': '2026-01-01T00:00:00.000Z',
    })
    page = await open(`/skills/${bad.id}`)
    await page.waitForTimeout(3000)
    await page.getByText(`· v${bad.version}`).waitFor()
    assert.equal(
      await page.getByRole('heading', { name: 'Skill removed' }).count(),
      0,
    )
    await shot(page, '8-corrected-after-later-takedown')
    await page.close()
    await db.doc(`skills/${bad.id}`).delete()

    // Listed, approved again, and not in the static files (a rebuild dropped
    // it before it was corrected): the live layer and its record show it.
    await db.doc('pulled_items/current').set({
      keys: [`skill:${fresh}`],
      updated_at: new Date().toISOString(),
    })
    await db.doc(`skills/${fresh}`).update({
      'stats.updated_at': new Date().toISOString(),
    })
    page = await open(`/skills/${fresh}`)
    await page.waitForTimeout(3000)
    await page.getByRole('heading', { name: `Live ${fresh}` }).waitFor()
    await page.close()
    page = await open('/skills')
    await page.getByText(`Live ${fresh}`).first().waitFor()
    await page.close()

    // A removed agent's address says so instead of showing the plain list.
    await db.doc('pulled_items/current').set({
      keys: [`skill:${bad.id}`, `agent:${agent.id}`],
      updated_at: new Date().toISOString(),
    })
    page = await open(`/agents/${agent.id}`)
    await page.getByRole('dialog', { name: 'Agent removed' }).waitFor()
    await shot(page, '7-agent-removed')
    await page.close()

    // Signed out reads nothing and keeps the static copy until the rebuild.
    const out = await browser.newContext({ viewport })
    const calls = []
    out.on('request', (r) => {
      if (/:8080|firestore\.googleapis/.test(r.url())) calls.push(r.url())
    })
    page = await open(`/skills/${bad.id}`, out)
    await page.getByText(`· v${bad.version}`).waitFor()
    await page.waitForTimeout(2000)
    assert.deepEqual(calls, [])
  })
}
