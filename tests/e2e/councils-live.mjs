// Run against the emulator preview with Auth and Firestore emulators running.
// A council published or restored after the site was built shows on the
// Councils page for signed-in people without a rebuild, goes away when taken
// down, and its owner is told why when a member is not public.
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
const catalog = JSON.parse(readFileSync('dist/catalog.json', 'utf8'))
const members = (Array.isArray(catalog) ? catalog : catalog.agents).slice(0, 2)

async function person(handle) {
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
  return { uid, handle }
}

for (const width of [1440, 375]) {
  test(`Councils page: publish, take down, restore, member down, ${width}px`, async (t) => {
    const browser = await chromium.launch()
    t.after(() => browser.close())
    await db.recursiveDelete(db.collection('councils'))
    await db.doc('pulled_items/current').set({ keys: [], updated_at: '' })
    const stamp = String(Date.now()).slice(-6)
    const owner = await person(`owner-${stamp}`)
    const other = await person(`other-${stamp}`)
    // The members also exist as records, as starter items do on the live site.
    for (const agent of members)
      await db.doc(`agents/${agent.id}`).set({
        ...agent,
        owner_uid: agent.author.uid,
        visibility: 'public',
        review_status: 'approved',
        shared_with: [],
      })
    const id = `new-team-${stamp}`
    const record = db.doc(`councils/${id}`)
    await record.set({
      council_schema_version: 1,
      id,
      version: '1.0.0',
      name: `New team ${stamp}`,
      description: 'A practice council that was published after the build.',
      author: {
        uid: owner.uid,
        name: owner.handle,
        handle: owner.handle,
        verified: false,
      },
      tags: ['practice'],
      members: members.map((agent, i) => ({
        ref: { kind: 'agent', id: agent.id, version: agent.version },
        role: 'Helper',
        order: i + 1,
      })),
      instructions: 'Run stage one, then stage two.',
      stats: { updated_at: new Date().toISOString() },
      visibility: 'public',
      owner_uid: owner.uid,
      review_status: 'pending',
    })

    const errors = []
    async function session(who) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
      })
      const page = await context.newPage()
      page.on('pageerror', (e) => errors.push(e.message))
      await page.addInitScript(() => {
        localStorage.setItem('agentlemon.firstVisit.seen', '1')
        localStorage.setItem('agentlemon.cookies', 'no')
      })
      if (!who) return page
      await page.goto(`${preview}/skills/new`)
      await page.locator('input[type=email]').fill(`${who.handle}@example.com`)
      await page.locator('input[type=password]').fill('a-practice-password')
      const terms = page.getByRole('dialog').getByRole('checkbox')
      if (await terms.count()) await terms.check()
      await page.locator('button[type=submit]').click()
      await page.locator('input[type=email]').waitFor({ state: 'detached' })
      await termsSaved(page)
      return page
    }
    const sessions = {
      owner: await session(owner),
      other: await session(other),
      out: await session(),
    }
    const shot = async (page, name) => {
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      assert.ok(wide <= 0, `${name} slides sideways by ${wide}px`)
      if (shots)
        await page.screenshot({ path: `${shots}/${name}-${width}.png` })
    }
    async function listed(who, expected, step) {
      const page = sessions[who]
      await page.goto(`${preview}/councils`)
      const card = page.getByText(`New team ${stamp}`)
      // A seed council shows that the static list has loaded.
      await page.locator('ul li').first().waitFor()
      if (expected) await card.waitFor()
      else await page.waitForTimeout(2500)
      assert.equal((await card.count()) > 0, expected, `${step}: ${who}`)
      await shot(page, `${step}-${who}`)
    }
    async function everyone(signedIn, step) {
      await listed('owner', signedIn, step)
      await listed('other', signedIn, step)
      await listed('out', false, step)
    }

    await everyone(false, '1-waiting')
    await record.update({ review_status: 'approved' })
    await everyone(true, '2-published')

    await sessions.other.getByText(`New team ${stamp}`).click()
    await sessions.other
      .getByText('A practice council that was published')
      .first()
      .waitFor()
    await shot(sessions.other, '3-opened-other')

    await record.update({ review_status: 'pending' })
    await db.doc('pulled_items/current').set({
      keys: [`council:${id}`],
      updated_at: new Date().toISOString(),
    })
    await everyone(false, '4-taken-down')
    await sessions.owner.goto(`${preview}/councils/${id}?mine=1`)
    await sessions.owner.getByText('This was removed as harmful.').waitFor()
    await shot(sessions.owner, '5-owner-removed')

    await record.update({ review_status: 'approved' })
    await db.doc('pulled_items/current').set({ keys: [], updated_at: '' })
    await everyone(true, '6-restored')

    await db.doc(`agents/${members[1].id}`).update({ visibility: 'private' })
    await sessions.owner.goto(`${preview}/councils/${id}?mine=1`)
    await sessions.owner
      .getByText(
        `Hidden from the Councils page: ${members[1].id} is not public`,
      )
      .waitFor()
    await shot(sessions.owner, '7-owner-member-down')
    await sessions.other.goto(`${preview}/councils/${id}?mine=1`)
    await sessions.other.getByText('New team').first().waitFor()
    assert.equal(
      await sessions.other.getByText('Hidden from the Councils page').count(),
      0,
    )
    await db.doc(`agents/${members[1].id}`).update({ visibility: 'public' })
    assert.deepEqual(errors, [])
  })
}
