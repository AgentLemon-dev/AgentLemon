// Run against the emulator preview with Auth and Firestore emulators running.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'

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
  await page.locator('button[type=submit]').click()
  await page.waitForURL(/\/skills\/new/)
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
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
            id: 'st-1',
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
        .getByRole('button', { name: /^(Follow|Request|Following)/ })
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
    await settings.getByText(/can see your bio, links, public stacks/).waitFor()
    await shot(owner, '2-settings')
    await settings.getByRole('button', { name: 'Approve' }).click()
    await settings.getByText('Follow requests (0)').waitFor()
    const details = await db.doc(`profile_details/${closed.uid}`).get()
    assert.equal(details.data().bio, '')
    assert.equal(details.data().avatar, 'bolt')
    const about = await db.doc(`profile_about/${closed.uid}`).get()
    assert.equal(about.data().bio, `Bio of ${closed.name}.`)

    await profile(closed)
    await seesAll(closed)
    await shot(page, '3-approved')

    // A public account that goes private hides them at once.
    const other = await visitor(open)
    await other.goto(`${preview}/settings#settings-privacy`)
    await other.getByRole('button', { name: 'Make my account private' }).click()
    await other
      .getByRole('button', { name: 'Make my account public' })
      .waitFor()
    await profile(open)
    await seesNone(open)
    await shot(page, '4-went-private')
    assert.deepEqual(errors, [])
  })
}
