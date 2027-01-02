// Run against the emulator preview with Auth and Firestore emulators running.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { termsSaved } from './signedIn.mjs'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'
const projectId = 'demo-agentlemon'
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId })
const accounts = getAuth(app)
const db = getFirestore(app)
const password = 'a-practice-password'
// One valid manifest, as the built catalog holds it.
const SEED_AGENT = JSON.parse(readFileSync('public/catalog.json', 'utf8'))[0]

async function person(handle, name, isPrivate = false) {
  const { uid } = await accounts.createUser({
    email: `${handle}@example.com`,
    password,
    emailVerified: true,
  })
  await db.doc(`users/${uid}`).set({
    handle,
    display_name: name,
    avatar_url: null,
    created_at: FieldValue.serverTimestamp(),
  })
  await db.doc(`handles/${handle}`).set({ uid })
  if (isPrivate) await db.doc(`account_privacy/${uid}`).set({ private: true })
  return { uid, handle, name, email: `${handle}@example.com` }
}

async function signIn(page, email) {
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.waitForURL(/\/skills\/new/)
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
}

// /u/<handle> reads authors from catalog.json, so add one agent per author.
async function addCatalogAuthors(page, authors) {
  await page.route('**/catalog.json', async (route) => {
    const response = await route.fetch()
    const catalog = await response.json()
    const base = catalog[0]
    for (const a of authors)
      catalog.push({
        ...base,
        id: `${a.handle}-brief`,
        name: `${a.name} brief`,
        author: { uid: a.uid, name: a.name, handle: a.handle, verified: false },
      })
    await route.fulfill({ response, json: catalog })
  })
}

for (const width of [1440, 375]) {
  test(`A private profile keeps bio, links and stacks for approved followers at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const viewer = await person(`viewer-${stamp}`, 'Viewer Person')
    const closed = await person(`closed-${stamp}`, 'Closed Person', true)
    const open = await person(`open-${stamp}`, 'Open Person')
    // Both start the old way: bio and links in profile_details.
    for (const p of [closed, open]) {
      await db.doc(`profile_details/${p.uid}`).set({
        bio: `Bio of ${p.name}.`,
        links: ['https://example.com/mine'],
        banner: 'dusk',
        avatar: 'bolt',
        updated_at: FieldValue.serverTimestamp(),
      })
      await db.doc(`profile_stacks/${p.uid}`).set({
        stacks: [
          {
            id: 'work:c1',
            name: 'Study stack',
            app: 'claude',
            color: 'teal',
            items: [`agent:${p.handle}-brief`],
          },
        ],
        updated_at: FieldValue.serverTimestamp(),
      })
    }
    await db
      .doc(`users/${closed.uid}`)
      .update({ avatar_url: 'https://photo.example/me.png' })
    await db.doc(`agents/${open.handle}-mine`).set({
      ...SEED_AGENT,
      id: `${open.handle}-mine`,
      name: 'Open agent',
      visibility: 'public',
      review_status: 'pending',
      owner_uid: open.uid,
      shared_with: [],
      stats: { stars: 0, views: 0, updated_at: new Date().toISOString() },
      author: {
        uid: open.uid,
        name: open.name,
        handle: open.handle,
        verified: false,
      },
    })
    const errors = []
    const shot = async (page, name) => {
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
        `${name} slides sideways`,
      )
      if (process.env.SHOTS)
        await page.screenshot({
          path: `${process.env.SHOTS}/${name}-${width}.png`,
        })
    }
    async function visitor(who) {
      const page = await browser.newPage({
        viewport: { width, height: 900 },
      })
      page.setDefaultTimeout(12000)
      // Close the first-visit pop-up before it opens.
      await page.addInitScript(() =>
        localStorage.setItem('agentlemon.firstVisit.seen', '1'),
      )
      page.on('pageerror', (error) => errors.push(error.message))
      await addCatalogAuthors(page, [closed, open])
      await page.route('https://photo.example/**', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>',
        }),
      )
      await signIn(page, who.email)
      return page
    }
    const page = await visitor(viewer)
    const main = page.getByRole('main')
    const profile = async (who) => {
      await page.goto(`${preview}/u/${who.handle}`)
      await main.getByRole('heading', { name: who.name, exact: true }).waitFor()
      // The follow button appears once the signed-in reads are back.
      await main
        .getByRole('button', { name: /^(Follow|Request|Following|Friends)/ })
        .first()
        .waitFor()
      await page.waitForTimeout(800)
    }
    const seesAll = async (who) => {
      await main.getByText(`Bio of ${who.name}.`).waitFor()
      await main.getByRole('link', { name: 'example.com/mine' }).waitFor()
      await main.getByRole('tab', { name: /Stacks/ }).waitFor()
    }
    const seesNone = async (who) => {
      assert.equal(await main.getByText(`Bio of ${who.name}.`).count(), 0)
      assert.equal(await main.getByText('example.com/mine').count(), 0)
      assert.equal(await main.getByRole('tab', { name: /Stacks/ }).count(), 0)
      await main.getByText(/shown only to approved followers/).waitFor()
    }

    await profile(open)
    await seesAll(open)

    await profile(closed)
    await seesNone(closed)
    // The chosen picture is closed, so the sign-in photo must not replace it.
    assert.equal(await main.locator('img[src*="photo.example"]').count(), 0)
    await shot(page, '1-not-approved')
    await main
      .getByRole('button', { name: 'Request to follow', exact: true })
      .click()
    await main.getByRole('button', { name: 'Requested', exact: true }).waitFor()
    await profile(closed)
    await seesNone(closed)

    // The owner approves. Opening their own profile moves the old bio.
    const owner = await visitor(closed)
    await owner.goto(`${preview}/me`)
    await owner.getByText(`Bio of ${closed.name}.`).waitFor()
    await owner.goto(`${preview}/settings#settings-privacy`)
    const settings = owner.locator('#settings-privacy').locator('xpath=..')
    await settings.getByText(/can see your bio, links, shared stacks/).waitFor()
    await shot(owner, '2-settings')
    await settings.getByRole('button', { name: 'Approve' }).click()
    await settings.getByText('Follow requests (0)').waitFor()
    const details = await db.doc(`profile_details/${closed.uid}`).get()
    assert.equal(details.data().bio, '')
    assert.equal(details.data().avatar, 'bolt')
    const about = await db.doc(`profile_about/${closed.uid}`).get()
    assert.equal(about.data().bio, `Bio of ${closed.name}.`)

    // An approved follower sees bio, links and the shared stack.
    await profile(closed)
    await seesAll(closed)
    await shot(page, '3-approved')

    // Once both follow each other, a friends-only item on the stack opens too.
    await db.doc(`users/${viewer.uid}/followers/${closed.uid}`).set({
      follower_uid: closed.uid,
      target_uid: viewer.uid,
      status: 'active',
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`agents/${closed.handle}-mine`).set({
      ...SEED_AGENT,
      id: `${closed.handle}-mine`,
      name: 'Friends only agent',
      visibility: 'friends',
      review_status: 'pending',
      owner_uid: closed.uid,
      shared_with: [],
      stats: { stars: 0, views: 0, updated_at: new Date().toISOString() },
      author: {
        uid: closed.uid,
        name: closed.name,
        handle: closed.handle,
        verified: false,
      },
    })
    await db.doc(`profile_stacks/${closed.uid}`).update({
      stacks: [
        {
          id: 'work:c1',
          name: 'Study stack',
          app: 'claude',
          color: 'teal',
          items: [`agent:${closed.handle}-mine`],
        },
      ],
    })
    await profile(closed)
    await seesAll(closed)
    await main.getByRole('tab', { name: /Stacks/ }).click()
    await main
      .locator('#profile-panel')
      .getByText('Friends only agent')
      .first()
      .waitFor()
    await shot(page, '3b-friend-stack')

    // A public account that goes private hides them at once.
    const other = await visitor(open)
    await other.goto(`${preview}/settings#settings-privacy`)
    await other.getByRole('button', { name: 'Make my account private' }).click()
    // The warning names what moves before anything changes.
    const confirm = other.getByRole('group', {
      name: 'Confirm private account',
    })
    await confirm.getByText(/Open agent/).waitFor()
    await shot(other, '4-warning')
    await confirm.getByRole('button', { name: 'Confirm private' }).click()
    await other
      .getByRole('button', { name: 'Make my account public' })
      .waitFor()
    await other.waitForTimeout(2000)
    const moved = await db.doc(`agents/${open.handle}-mine`).get()
    assert.equal(moved.data().visibility, 'friends')
    await profile(open)
    await seesNone(open)
    await shot(page, '5-went-private')

    // The private account's choices no longer offer Public.
    await other.goto(`${preview}/me`)
    await other.getByRole('button', { name: 'Change visibility' }).click()
    const choice = other.getByRole('radio', { name: /Public/ })
    // Disabled once the privacy setting has been read.
    await other.locator('fieldset input[type=radio]:disabled').waitFor()
    assert.equal(await choice.isDisabled(), true)
    await choice.scrollIntoViewIfNeeded()
    await shot(other, '6-public-off')
    assert.deepEqual(errors, [])
  })
}

for (const width of [1440, 375]) {
  test(`Old items cannot block going private or reopen bookmarks at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const broken = await person(`broken-${stamp}`, 'Broken Person')
    const older = await person(`older-${stamp}`, 'Older Person', true)
    // A stored item that today's validation rejects.
    await db.doc(`agents/${broken.handle}-old`).set({
      owner_uid: broken.uid,
      visibility: 'public',
      name: 'Damaged agent',
    })
    const saves = db.doc(`liked/${older.uid}`)
    const stored = async () => (await saves.get()).data().visibility
    await saves.set({
      items: ['agent:concept-explainer'],
      visibility: 'public',
      updated_at: FieldValue.serverTimestamp(),
    })
    async function visitor(who) {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      page.setDefaultTimeout(12000)
      await page.addInitScript(() =>
        localStorage.setItem('agentlemon.firstVisit.seen', '1'),
      )
      await signIn(page, who.email)
      return page
    }

    const first = await visitor(broken)
    await first.goto(`${preview}/settings#settings-privacy`)
    await first.getByRole('button', { name: 'Make my account private' }).click()
    await first
      .getByRole('group', { name: 'Confirm private account' })
      .getByText(/Damaged agent/)
      .waitFor()
    await first.getByRole('button', { name: 'Confirm private' }).click()
    await first.getByText(/could not be moved: Damaged agent/).waitFor()
    const privacy = await db.doc(`account_privacy/${broken.uid}`).get()
    assert.equal(privacy.data().private, true)

    // Clicking the already ticked Friends stores it.
    const second = await visitor(older)
    await second.goto(`${preview}/me`)
    await second.getByRole('button', { name: /^Liked/ }).click()
    const friends = second.getByRole('radio', { name: 'Friends only' })
    await second.locator('input[type=radio][value=public]:disabled').waitFor()
    assert.equal(await friends.isChecked(), true)
    assert.equal(await stored(), 'public')
    await friends.click()
    await second.waitForTimeout(1500)
    assert.equal(await stored(), 'friends')

    // Editing a still-Public skill: it moves to Friends, then the edit saves.
    const id = `${older.handle}-skill`
    const text = `---\nname: ${id}\ndescription: Fill in forms.\n---\n\n# Forms\n\nRead the input, then write the report.\n`
    await db.doc(`skills/${id}`).set({
      skill_schema_version: 1,
      id,
      name: id,
      version: '1.0.0',
      description: 'Fill in forms.',
      visibility: 'public',
      review_status: 'approved',
      owner_uid: older.uid,
      author: {
        uid: older.uid,
        name: older.name,
        handle: older.handle,
        verified: false,
      },
      tags: ['documents'],
      files: [{ path: 'SKILL.md', kind: 'instructions', content: text }],
      stats: { updated_at: new Date().toISOString() },
    })
    await second.goto(`${preview}/skills/new?edit=${id}`)
    await second.getByText('Advanced: version').click()
    await second.locator('main details input').fill('1.0.1')
    await second.waitForTimeout(1000)
    await second
      .getByRole('button', { name: 'Save and share with friends' })
      .click()
    await second.waitForTimeout(3000)
    const edited = (await db.doc(`skills/${id}`).get()).data()
    assert.deepEqual(
      [edited.visibility, edited.version],
      ['friends', '1.0.1'],
      (await second.locator('main').innerText()).slice(-900),
    )

    // Going public never brings back an older Public choice.
    await saves.update({ visibility: 'public' })
    await second.goto(`${preview}/settings#settings-privacy`)
    await second.getByRole('button', { name: 'Make my account public' }).click()
    await second
      .getByRole('button', { name: 'Make my account private' })
      .waitFor()
    assert.equal(await stored(), 'friends')
  })
}
