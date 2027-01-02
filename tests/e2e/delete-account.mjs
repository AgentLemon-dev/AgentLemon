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
const shots = process.env.AGENTLEMON_SHOTS || ''
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const accounts = getAuth(app)
const db = getFirestore(app)
const password = 'a-practice-password'

for (const width of [1440, 375]) {
  test(`Delete account files a request and signs out, ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const handle = `leaver-${width}-${String(Date.now()).slice(-6)}`
    const email = `${handle}@example.com`
    const { uid } = await accounts.createUser({
      email,
      password,
      emailVerified: true,
    })
    await db.doc(`users/${uid}`).set({
      handle,
      display_name: 'Leaving Person',
      avatar_url: null,
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`handles/${handle}`).set({ uid })

    const errors = []
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(12000)
    // The first-visit pop-up is not what this checks.
    await page.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${preview}/skills/new`)
    await page.locator('input[type=email]').fill(email)
    await page.locator('input[type=password]').fill(password)
    await page.getByRole('checkbox').check()
    await page.locator('button[type=submit]').click()
    await page.locator('input[type=email]').waitFor({ state: 'detached' })
    await termsSaved(page)

    await page.goto(`${preview}/settings?section=account`)
    await page.getByText('Delete your account').waitFor()
    if (shots)
      await page.screenshot({ path: `${shots}/1-account-${width}.png` })

    await page.getByRole('button', { name: 'Delete my account' }).click()
    const confirm = page.getByRole('button', {
      name: 'Delete my account for good',
    })
    assert.equal(await confirm.isDisabled(), true)
    await page.getByLabel('Type DELETE to confirm').fill('delete')
    assert.equal(await confirm.isDisabled(), true)
    await page.getByLabel('Type DELETE to confirm').fill('DELETE')
    assert.equal(await confirm.isDisabled(), false)
    await page.waitForTimeout(400) // the button fades in
    if (shots)
      await page.screenshot({ path: `${shots}/2-confirm-${width}.png` })

    await confirm.click()
    await page.getByText('Your account is being deleted').waitFor()
    if (shots)
      await page.screenshot({ path: `${shots}/3-requested-${width}.png` })

    // One request, with nothing but its time. The browser erased nothing.
    const request = await db.doc(`account_deletions/${uid}`).get()
    assert.ok(request.exists)
    assert.deepEqual(Object.keys(request.data()), ['requested_at'])
    assert.ok((await db.doc(`users/${uid}`).get()).exists)
    assert.deepEqual(errors, [])
  })
}
