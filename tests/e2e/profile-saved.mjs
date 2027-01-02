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
  test(`Like an agent and control who sees Liked at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const owner = await person(`saver-${stamp}`, 'Saver Person')
    const stranger = await person(`stranger-${stamp}`, 'Stranger Person')
    const errors = []
    const overflow = (page) =>
      page.evaluate(() => document.documentElement.scrollWidth > innerWidth)

    const seen = () => localStorage.setItem('agentlemon.firstVisit.seen', '1')
    const mine = await browser.newPage({ viewport: { width, height: 900 } })
    await mine.addInitScript(seen)
    // A thumbs up needs the item's record; the catalog is only files here.
    for (const entry of JSON.parse(readFileSync('public/catalog.json', 'utf8')))
      await db.doc(`agents/${entry.id}`).set({
        owner_uid: 'seed',
        visibility: 'public',
        review_status: 'approved',
        version: entry.version,
        stats: { stars: 0 },
      })
    mine.setDefaultTimeout(12000)
    mine.on('pageerror', (error) => errors.push(error.message))
    await signIn(mine, owner.email)
    const [{ id }] = JSON.parse(readFileSync('public/catalog.json', 'utf8'))
    await mine.goto(`${preview}/agents/${id}`)
    const agentName = await mine
      .getByRole('dialog')
      .getByRole('heading')
      .first()
      .innerText()
    await mine.getByRole('button', { name: /^Thumbs up,/ }).click()
    let saved
    for (let wait = 0; wait < 50 && !saved?.items.length; wait++) {
      await new Promise((resolve) => setTimeout(resolve, 200))
      saved = (await db.doc(`liked/${owner.uid}`).get()).data()
    }
    assert.equal(saved.items.length, 1)
    assert.equal(saved.visibility, 'private')

    await mine.goto(`${preview}/me?show=saved`)
    const panel = mine.locator('#me-saved').locator('xpath=..')
    await panel.getByText(agentName).first().waitFor()
    assert.equal(await overflow(mine), false)

    // Private: a stranger sees no Saved tab. Everyone: they see the item.
    const other = await browser.newPage({ viewport: { width, height: 900 } })
    await other.addInitScript(seen)
    other.setDefaultTimeout(12000)
    other.on('pageerror', (error) => errors.push(error.message))
    await other.route('**/catalog.json', async (route) => {
      const response = await route.fetch()
      const catalog = await response.json()
      catalog.push({
        ...catalog[0],
        id: `${owner.handle}-brief`,
        name: 'Saver brief',
        author: {
          uid: owner.uid,
          name: owner.name,
          handle: owner.handle,
          verified: false,
        },
      })
      await route.fulfill({ response, json: catalog })
    })
    await signIn(other, stranger.email)
    await other.goto(`${preview}/u/${owner.handle}`)
    await other.getByRole('tab', { name: /Agents/ }).waitFor()
    assert.equal(await other.getByRole('tab', { name: /Liked/ }).count(), 0)

    await panel.getByLabel('Everyone').check()
    await panel.getByText(/Anyone signed in can see/).waitFor()
    for (let wait = 0; wait < 50; wait++) {
      const data = (await db.doc(`liked/${owner.uid}`).get()).data()
      if (data.visibility === 'public') break
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    assert.equal(
      (await db.doc(`liked/${owner.uid}`).get()).data().visibility,
      'public',
    )
    await other.reload()
    await other.getByRole('tab', { name: /Liked/ }).click()
    await other.getByRole('main').getByText(agentName).first().waitFor()
    assert.equal(await overflow(other), false)

    // Removing it from your own tab empties the list.
    await panel.getByRole('button', { name: /^Remove .* from Liked$/ }).click()
    await panel.getByText(/Nothing here/).waitFor()
    for (let wait = 0; wait < 50; wait++) {
      const data = (await db.doc(`liked/${owner.uid}`).get()).data()
      if (data.items.length === 0) break
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    assert.deepEqual(
      (await db.doc(`liked/${owner.uid}`).get()).data().items,
      [],
    )
    assert.deepEqual(errors, [])
  })
}
