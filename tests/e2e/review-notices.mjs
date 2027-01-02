// Run against the emulator preview with Auth and Firestore emulators running.
// A user whose skill was just approved sees it in the bell and can dismiss it.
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
const shots = process.env.AGENTLEMON_SHOTS
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const accounts = getAuth(app)
const db = getFirestore(app)
const password = 'a-practice-password'
const samples = JSON.parse(
  readFileSync(new URL('../fixtures/sample-skills.json', import.meta.url)),
)

for (const width of [1440, 375]) {
  test(`Approved skill shows in the bell at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const handle = `notice-${width}-${String(Date.now()).slice(-6)}`
    const { uid } = await accounts.createUser({
      email: `${handle}@example.com`,
      password,
      emailVerified: true,
    })
    await db.doc(`users/${uid}`).set({
      handle,
      display_name: 'Notice Person',
      avatar_url: null,
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`handles/${handle}`).set({ uid })
    // A skill's name must equal the one in its SKILL.md, so each width
    // takes a different sample and the run can be repeated on a fresh emulator.
    const sample = samples[width === 1440 ? 0 : 1]
    const id = sample.id
    await db.doc(`skills/${id}`).set({
      ...sample,
      owner_uid: uid,
      review_status: 'approved',
      author: { ...sample.author, uid, handle },
      stats: { updated_at: new Date(Date.now() - 86_400_000).toISOString() },
    })
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    })
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))

    await page.goto(`${preview}/skills/new`)
    await page.getByRole('checkbox', { name: /13 or older/ }).check()
    await page.locator('input[type=email]').fill(`${handle}@example.com`)
    await page.locator('input[type=password]').fill(password)
    await page.locator('button[type=submit]').click()
    await page.locator('input[type=email]').waitFor({ state: 'detached' })
    await termsSaved(page)
    await page.goto(`${preview}/`)

    await page.getByRole('button', { name: /^Updates/ }).waitFor()
    await page.getByRole('button', { name: 'Updates, 1 new' }).click()
    const panel = page.getByRole('dialog', { name: 'Updates' })
    await panel.getByText(id).waitFor()
    await panel.getByText(/is public and shows Pending verification/).waitFor()
    if (shots)
      await page.screenshot({ path: `${shots}/notice-open-${width}.png` })

    // Dismiss: gone, and it stays gone after a reload.
    await panel.getByRole('button', { name: 'Dismiss' }).click()
    await panel.getByText(/Nothing new/).waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
    assert.deepEqual(errors, [])
  })
}
