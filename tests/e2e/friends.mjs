// Run against the emulator preview with Auth and Firestore emulators running.
import assert from 'node:assert/strict'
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

const shots = process.env.AGENTLEMON_SHOTS

for (const width of [1440, 375]) {
  test(`Follow back makes friends and unfollowing ends it at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const viewer = await person(`fviewer-${stamp}`, 'Viewer Person')
    const other = await person(`ffriend-${stamp}`, 'Friend Person')
    const closed = await person(`fclosed-${stamp}`, 'Closed Person', true)
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await addCatalogAuthors(page, [other, closed])
    await signIn(page, viewer.email)
    const main = page.getByRole('main')
    const button = (name) => main.getByRole('button', { name, exact: true })
    const shot = (name) =>
      shots && page.screenshot({ path: `${shots}/${width}-${name}.png` })
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

    // They already follow the viewer, so the button offers Follow back.
    await db.doc(`users/${viewer.uid}/followers/${other.uid}`).set({
      follower_uid: other.uid,
      target_uid: viewer.uid,
      status: 'active',
      created_at: FieldValue.serverTimestamp(),
    })
    await page.goto(`${preview}/u/${other.handle}`)
    await button('Follow back').waitFor()
    await shot('1-follow-back')
    await button('Follow back').click()
    await button('Friends').waitFor()
    await shot('2-friends')
    await page.reload()
    await button('Friends').waitFor()
    assert.equal(await overflow(), true)

    // Followers and following lists them.
    await page.goto(`${preview}/connections?tab=followers`)
    await main.getByText(other.handle).first().waitFor()
    await shot('3-friends-page')

    // Unfollowing ends the friendship; they still follow the viewer.
    await page.goto(`${preview}/u/${other.handle}`)
    await button('Friends').click()
    await button('Follow back').waitFor()
    assert.equal(
      (await db.doc(`users/${other.uid}/followers/${viewer.uid}`).get()).exists,
      false,
    )

    // A private account: Requested is not friendship.
    await db.doc(`users/${viewer.uid}/followers/${closed.uid}`).set({
      follower_uid: closed.uid,
      target_uid: viewer.uid,
      status: 'active',
      created_at: FieldValue.serverTimestamp(),
    })
    await page.goto(`${preview}/u/${closed.handle}`)
    await button('Follow back').or(button('Request to follow')).waitFor()
    await button('Request to follow').click()
    await button('Requested').waitFor()
    await shot('4-requested')
    await db
      .doc(`users/${closed.uid}/followers/${viewer.uid}`)
      .update({ status: 'active' })
    await page.reload()
    await button('Friends').waitFor()
    await shot('5-private-friends')
    assert.equal(await overflow(), true)
    assert.deepEqual(errors, [])
  })
}
