// Run against the emulator preview with Auth and Firestore emulators running.
// A harmful take-down appears on the Removed tab; its author asks for a review;
// a reviewer restores it unchanged or keeps it removed.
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
const [sample] = JSON.parse(readFileSync('dist/skills.json', 'utf8')).skills
const full = JSON.parse(
  readFileSync(`dist/skills/${sample.id}/${sample.version}.json`, 'utf8'),
)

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
  test(`Removed tab: ask, restore, keep removed, ${width}px`, async (t) => {
    const browser = await chromium.launch()
    t.after(() => browser.close())
    await db.recursiveDelete(db.collection('skills'))
    await db.recursiveDelete(db.collection('review_requests'))
    await db.doc('pulled_items/current').set({ keys: [], updated_at: '' })
    const stamp = String(Date.now()).slice(-6)
    const author = await person(`author-${stamp}`)
    const reviewer = await person(`reviewer-${stamp}`)
    await db.doc(`admins/${reviewer.uid}`).set({})

    async function publish(id, owner) {
      const record = {
        ...full,
        id,
        name: id,
        title: id,
        description: `Practice skill ${id}.`,
        author: {
          uid: owner.uid,
          name: owner.handle,
          handle: owner.handle,
          verified: false,
        },
        files: [
          {
            path: 'SKILL.md',
            kind: 'instructions',
            content: `---\nname: ${id}\ndescription: Practice skill ${id}.\n---\n\n# ${id}\n\nThis is the exact text that was published.\n`,
          },
        ],
        owner_uid: owner.uid,
        visibility: 'public',
        review_status: 'approved',
        stats: {
          updated_at: new Date().toISOString(),
          thumbs_up: 0,
          thumbs_down: 0,
        },
      }
      await db.doc(`skills/${id}`).set(record)
      await db.doc(`skill_versions/${id}@${record.version}`).set(record)
      // A vote after approval, as on the live site.
      await db.doc(`skills/${id}`).update({ 'stats.thumbs_up': 1 })
    }
    const wrong = `wrong-${stamp}`
    const bad = `bad-${stamp}`
    const own = `own-${stamp}`
    await publish(wrong, author)
    await publish(bad, author)
    await publish(own, reviewer)

    const viewport = { width, height: 900 }
    const errors = []
    async function session(who) {
      const context = await browser.newContext({ viewport })
      const page = await context.newPage()
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('dialog', (d) => d.accept())
      await page.addInitScript(() => {
        localStorage.setItem('agentlemon.firstVisit.seen', '1')
        localStorage.setItem('agentlemon.cookies', 'no')
      })
      await page.goto(`${preview}/skills/new`)
      await page.locator('input[type=email]').fill(`${who.handle}@example.com`)
      await page.locator('input[type=password]').fill('a-practice-password')
      const terms = page.getByRole('dialog').getByRole('checkbox')
      if (await terms.count()) await terms.check()
      await page.locator('button[type=submit]').click()
      await page
        .locator('input[type=email]')
        .waitFor({ state: 'detached' })
        .catch(async (error) => {
          if (shots) await page.screenshot({ path: '/tmp/signin.png' })
          throw error
        })
      await termsSaved(page)
      return page
    }
    const shot = async (page, name) => {
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      assert.ok(wide <= 0, `${name} slides sideways by ${wide}px`)
      if (shots)
        await page.screenshot({
          path: `${shots}/${name}-${width}.png`,
          fullPage: true,
        })
    }

    const admin = await session(reviewer)
    async function queue() {
      await admin.goto(`${preview}/review`)
      await admin
        // The name gains the request number once it has loaded.
        .getByRole('button', { name: /^Skills( \d+ review requests?)?$/ })
        .last()
        .click()
    }

    // Take all three down as harmful, through the Published list.
    await queue()
    await admin.getByRole('tab', { name: 'Published' }).last().click()
    for (const id of [wrong, bad, own]) {
      const row = admin.locator('li', {
        has: admin.getByRole('button', { name: new RegExp(`^${id} v`) }),
      })
      await row.getByRole('button', { name: new RegExp(`^${id} v`) }).click()
      await row.getByRole('button', { name: 'Take down' }).click()
      await row.getByRole('button', { name: 'Take it down' }).click()
      await row.getByText('Taken down.').first().waitFor()
    }
    await admin.waitForTimeout(1500)
    assert.equal(
      (await db.doc(`removed_items/skill_${wrong}`).get()).exists,
      true,
    )

    // The author asks for a review from My items.
    const mine = await session(author)
    await mine.goto(`${preview}/me`)
    const ask = mine.getByRole('button', { name: 'Ask for a review' })
    await ask.first().waitFor()
    await shot(mine, '1-author-removed')
    for (const id of [wrong, bad]) {
      const card = mine.locator('ul > li', { hasText: id }).first()
      await card.getByRole('button', { name: 'Ask for a review' }).click()
      await card.getByText('Requested.').waitFor()
    }
    await shot(mine, '2-author-asked')

    async function removedTab() {
      await queue()
      await admin
        .getByRole('tab', { name: /^Removed/ })
        .last()
        .click()
    }
    // Two authors' requests show as a number before the tab is opened.
    await queue()
    await admin
      .getByRole('button', { name: 'Skills 2 review requests' })
      .waitFor()
    await admin
      .getByRole('tab', { name: 'Removed 2 review requests' })
      .waitFor()
    await shot(admin, '8-request-numbers')

    // The menu reads the number itself, without a visit to the Review queue.
    await admin.goto(`${preview}/skills`)
    await admin
      .getByRole('button', {
        name: width > 768 ? 'Admin' : 'More',
        exact: true,
      })
      .click()
    await admin
      .getByRole('dialog')
      .getByRole('link', { name: /^Review queue\s*2$/ })
      .waitFor()
    await admin.waitForTimeout(600)
    await shot(admin, '10-menu-number')
    const row = (id) =>
      admin.locator('li', {
        has: admin.getByRole('heading', { name: id, exact: true }),
      })
    await removedTab()
    await admin.waitForTimeout(3000)
    if (shots) await admin.screenshot({ path: '/tmp/tab.png', fullPage: true })
    await row(wrong).getByRole('button', { name: 'Restore' }).waitFor()
    await row(own).getByText('another reviewer has to restore it').waitFor()
    assert.equal(
      await row(own).getByRole('button', { name: 'Restore' }).count(),
      0,
    )
    await shot(admin, '3-removed-tab')
    await row(wrong)
      .getByRole('button', { name: /Read the removed text/ })
      .click()
    await row(wrong).getByText('This is the exact text').first().waitFor()
    await shot(admin, '4-removed-text')

    await row(wrong).getByRole('button', { name: 'Restore' }).click()
    await row(wrong).getByText('Restored.').waitFor()
    await row(bad).getByRole('button', { name: 'Keep removed' }).click()
    await row(bad).getByText('Kept removed.').waitFor()
    await shot(admin, '5-restored-and-kept')
    // Both answered, so the numbers go.
    await admin.getByRole('button', { name: 'Skills', exact: true }).waitFor()
    await admin.getByRole('tab', { name: 'Removed', exact: true }).waitFor()
    await admin.waitForTimeout(1000)

    const back = (await db.doc(`skills/${wrong}`).get()).data()
    assert.equal(back.review_status, 'approved')
    assert.equal(back.stats.thumbs_up, 1)
    assert.equal(
      (await db.doc(`skills/${bad}`).get()).get('review_status'),
      'rejected',
    )
    const keys = (await db.doc('pulled_items/current').get()).get('keys')
    assert.deepEqual(keys.sort(), [`skill:${bad}`, `skill:${own}`].sort())
    assert.equal(
      (await db.doc(`review_requests/skill_${bad}`).get()).exists,
      false,
    )
    assert.equal(
      (await db.doc(`removed_items/skill_${wrong}`).get()).exists,
      false,
    )

    // An edited item cannot be restored.
    await db.doc(`skills/${bad}`).update({
      description: 'Edited after the takedown.',
      review_status: 'pending',
    })
    await removedTab()
    await row(bad).getByText('The author changed it').waitFor()
    assert.equal(
      await row(bad).getByRole('button', { name: 'Restore' }).count(),
      0,
    )
    await shot(admin, '6-edited-stays-removed')

    // The agent and council queues have the same list.
    await admin.goto(`${preview}/review`)
    await admin
      .getByRole('tab', { name: 'Removed', exact: true })
      .first()
      .click()
    await admin.getByText('No agent is removed as harmful.').waitFor()
    await admin
      .getByRole('button', { name: 'Councils', exact: true })
      .last()
      .click()
    await admin.getByLabel('Council submissions').selectOption('removed')
    await admin.getByText('No council is removed as harmful.').waitFor()
    await shot(admin, '7-councils-removed')

    await db.doc('pulled_items/current').set({
      keys: ['council:asked-council'],
      updated_at: new Date().toISOString(),
    })
    await db.doc('review_requests/council_asked-council').set({
      kind: 'council',
      item_id: 'asked-council',
      owner_uid: author.uid,
      requested_at: new Date().toISOString(),
    })
    await admin.goto(`${preview}/review`)
    await admin
      .getByRole('button', { name: 'Councils 1 review request' })
      .click()
    await admin
      .getByRole('button', { name: '1 review request', exact: true })
      .waitFor()
    await shot(admin, '9-council-request')
    await admin
      .getByRole('button', { name: '1 review request', exact: true })
      .click()
    await admin.getByText('The author asked for a review').waitFor()
    assert.deepEqual(errors, [])
  })
}
