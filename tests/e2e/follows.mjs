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

for (const width of [1440, 375]) {
  test(`Follow, request and approve at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const viewer = await person(`viewer-${stamp}`, 'Viewer Person')
    const open = await person(`open-${stamp}`, 'Open Person')
    const closed = await person(`closed-${stamp}`, 'Closed Person', true)
    const errors = []
    const overflow = (page) =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

    // The viewer follows a public account and requests a private one.
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => errors.push(error.message))
    await addCatalogAuthors(page, [open, closed])
    await signIn(page, viewer.email)
    const main = page.getByRole('main')
    const button = (name) => main.getByRole('button', { name, exact: true })

    await page.goto(`${preview}/u/${open.handle}`)
    await button('Follow').click()
    await button('Following').waitFor()
    await main.getByText(/^1 follower$/).waitFor()
    assert.equal(
      (await db.doc(`users/${open.uid}/followers/${viewer.uid}`).get()).data()
        .status,
      'active',
    )
    await page.reload()
    await button('Following').waitFor()
    await button('Following').click()
    await button('Follow').waitFor()
    assert.equal(
      (await db.doc(`users/${open.uid}/followers/${viewer.uid}`).get()).exists,
      false,
    )

    await page.goto(`${preview}/u/${closed.handle}`)
    await main
      .getByText(/Private account\. Followers are visible once/)
      .waitFor()
    await button('Request to follow').click()
    await button('Requested').waitFor()
    assert.equal(
      (await db.doc(`users/${closed.uid}/followers/${viewer.uid}`).get()).data()
        .status,
      'pending',
    )
    assert.equal(await overflow(page), true)

    // The private account sees the request, approves it, then goes public.
    const owner = await browser.newPage({ viewport: { width, height: 900 } })
    owner.setDefaultTimeout(12000)
    owner.on('pageerror', (error) => errors.push(error.message))
    await signIn(owner, closed.email)
    await owner.goto(`${preview}/settings#settings-privacy`)
    const settings = owner.locator('#settings-privacy').locator('xpath=..')
    await settings.getByText('Follow requests (1)').waitFor()
    await settings.getByText(viewer.name).waitFor()
    await settings.getByRole('button', { name: 'Approve' }).click()
    await settings.getByText('Follow requests (0)').waitFor()
    await settings.getByText('1 follower', { exact: true }).waitFor()
    assert.equal(
      (await db.doc(`users/${closed.uid}/followers/${viewer.uid}`).get()).data()
        .status,
      'active',
    )
    await settings
      .getByRole('button', { name: 'Make my account public' })
      .click()
    await settings.getByText(/Your account is public/).waitFor()
    assert.equal(
      (await db.doc(`account_privacy/${closed.uid}`).get()).data().private,
      false,
    )
    assert.equal(await overflow(owner), true)
    assert.deepEqual(errors, [])
  })
}
