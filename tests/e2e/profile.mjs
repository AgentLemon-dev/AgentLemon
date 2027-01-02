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
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const accounts = getAuth(app)
const db = getFirestore(app)
const password = 'a-practice-password'

async function person(handle, name) {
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

for (const width of [1440, 375]) {
  test(`Edit profile and visit it at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const owner = await person(`owner-${stamp}`, 'Owner Person')
    const visitor = await person(`visitor-${stamp}`, 'Visitor Person')
    const friend = await person(`friend-${stamp}`, 'Friend Person')
    for (const [a, b] of [
      [owner, friend],
      [friend, owner],
    ])
      await db.doc(`users/${a.uid}/relationships/${b.uid}`).set({
        sender_uid: owner.uid,
        status: 'accepted',
        created_at: FieldValue.serverTimestamp(),
      })
    const errors = []
    const overflow = (page) =>
      page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    const route = (page) =>
      page.route('**/catalog.json', async (r) => {
        const response = await r.fetch()
        const catalog = await response.json()
        catalog.push({
          ...catalog[0],
          id: `${owner.handle}-brief`,
          name: 'Owner brief',
          author: {
            uid: owner.uid,
            name: owner.name,
            handle: owner.handle,
            verified: false,
          },
        })
        await r.fulfill({ response, json: catalog })
      })

    // The owner edits the profile: banner, photo, bio and a link.
    const mine = await browser.newPage({ viewport: { width, height: 900 } })
    mine.setDefaultTimeout(12000)
    mine.on('pageerror', (error) => errors.push(error.message))
    await signIn(mine, owner.email)
    await mine.goto(`${preview}/me`)
    await mine.getByRole('button', { name: 'Edit profile' }).click()
    const dialog = mine.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Orchid current' }).click()
    await dialog.getByRole('button', { name: 'Citrine ring' }).click()
    await dialog.getByLabel('Bio').fill('Builds review agents.')
    await dialog
      .getByLabel('Link 1', { exact: true })
      .fill('http://not-secure.example.com')
    await dialog.getByRole('button', { name: 'Save profile' }).click()
    await dialog.getByText(/is not a link that starts with https/).waitFor()
    await dialog.getByLabel('Link 1', { exact: true }).fill('example.com/owner')
    await dialog.getByRole('button', { name: 'Save profile' }).click()
    await dialog.waitFor({ state: 'detached' })
    await mine.getByText('Builds review agents.').waitFor()
    const saved = (await db.doc(`profile_details/${owner.uid}`).get()).data()
    assert.equal(saved.banner, 'orchid-current')
    assert.equal(saved.avatar, 'citrine-ring')
    const about = (await db.doc(`profile_about/${owner.uid}`).get()).data()
    assert.deepEqual(about.links, ['https://example.com/owner'])
    assert.deepEqual(saved.links, [])
    assert.equal(await overflow(mine), false)

    // A visitor sees it, and the link opens safely.
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(12000)
    page.on('pageerror', (error) => errors.push(error.message))
    await route(page)
    await signIn(page, visitor.email)
    await page.goto(`${preview}/u/${owner.handle}`)
    const main = page.getByRole('main')
    await main.getByText('Builds review agents.').waitFor()
    const link = main.getByRole('link', { name: 'example.com/owner' })
    assert.equal(await link.getAttribute('href'), 'https://example.com/owner')
    assert.match(await link.getAttribute('rel'), /noopener/)
    await main.getByRole('tab', { name: /Skills/ }).click()
    await main.getByText(/No public skills from/).waitFor()
    assert.equal(await overflow(page), false)

    // A friend loads the same page without errors and sees the friends note.
    const pal = await browser.newPage({ viewport: { width, height: 900 } })
    pal.setDefaultTimeout(12000)
    pal.on('pageerror', (error) => errors.push(error.message))
    await route(pal)
    await signIn(pal, friend.email)
    await pal.goto(`${preview}/u/${owner.handle}`)
    await pal.getByText(/You are friends, so you can open them/).waitFor()
    assert.deepEqual(errors, [])
  })
}
