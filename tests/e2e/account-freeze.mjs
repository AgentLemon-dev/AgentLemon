// Run against the emulator preview with Auth and Firestore emulators running.
// An admin freezes a person from the Review queue; the frozen person sees the
// notice; the admin unfreezes; an admin account cannot be frozen.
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

async function person(handle, admin = false) {
  const email = `${handle}@example.com`
  const { uid } = await accounts.createUser({
    email,
    password,
    emailVerified: true,
  })
  await db.doc(`users/${uid}`).set({
    handle,
    display_name: handle,
    avatar_url: null,
    created_at: FieldValue.serverTimestamp(),
  })
  await db.doc(`handles/${handle}`).set({ uid })
  if (admin) await db.doc(`admins/${uid}`).set({})
  return { uid, email }
}

// The page can show a change before the server has committed it.
async function until(check) {
  for (let i = 0; i < 40; i += 1) {
    const value = await check()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('Timed out waiting for the database')
}

async function signIn(browser, width, email) {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  page.setDefaultTimeout(12000)
  await page.addInitScript(() =>
    localStorage.setItem('agentlemon.firstVisit.seen', '1'),
  )
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
  return page
}

for (const width of [1440, 375]) {
  test(`Admin freezes and unfreezes an account, ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const tag = `${width}${String(Date.now()).slice(-5)}`
    const boss = await person(`boss-${tag}`, true)
    const other = await person(`otheradmin-${tag}`, true)
    const bot = await person(`bot-${tag}`)
    const errors = []

    const admin = await signIn(browser, width, boss.email)
    admin.on('pageerror', (e) => errors.push(e.message))
    await admin.goto(`${preview}/review`)
    await admin.getByRole('button', { name: 'Freeze', exact: true }).click()
    await admin.getByText('Freeze an account', { exact: true }).waitFor()
    if (shots)
      await admin.screenshot({ path: `${shots}/1-freeze-tab-${width}.png` })

    // An admin account is found, and the rules then refuse the freeze.
    await admin.getByLabel('Username or account id').fill(`otheradmin-${tag}`)
    await admin.getByRole('button', { name: 'Find account' }).click()
    await admin.getByRole('button', { name: 'Freeze this account' }).click()
    await admin.getByText('Admin accounts cannot be frozen').waitFor()
    assert.equal(
      (await db.doc(`frozen_accounts/${other.uid}`).get()).exists,
      false,
    )
    if (shots)
      await admin.screenshot({ path: `${shots}/2-admin-refused-${width}.png` })
    await admin.getByRole('button', { name: 'Cancel' }).click()

    // The bot: find, add a note, freeze.
    await admin.getByLabel('Username or account id').fill(`@bot-${tag}`)
    await admin.getByRole('button', { name: 'Find account' }).click()
    await admin
      .getByLabel('Note they will see (optional)')
      .fill('Unusual activity, looks automated.')
    if (shots)
      await admin.screenshot({ path: `${shots}/3-confirm-${width}.png` })
    await admin.getByRole('button', { name: 'Freeze this account' }).click()
    await admin.getByText(`is frozen.`).waitFor()
    const entry = await until(async () => {
      const snap = await db.doc(`frozen_accounts/${bot.uid}`).get()
      return snap.exists ? snap : null
    })
    assert.ok(entry.exists)
    assert.equal(entry.get('frozen_by'), boss.uid)
    await admin.getByText('Frozen now').waitFor()
    await admin.getByRole('button', { name: 'Unfreeze' }).waitFor()
    if (shots) {
      await admin.getByText('Frozen now').scrollIntoViewIfNeeded()
      await admin.evaluate(() => window.scrollBy(0, -80))
      await admin.screenshot({ path: `${shots}/4-frozen-list-${width}.png` })
    }

    // The frozen person sees why.
    const frozen = await signIn(browser, width, bot.email)
    await frozen.goto(`${preview}/`)
    await frozen.getByText('This account is frozen').waitFor()
    await frozen.getByText('Unusual activity, looks automated.').waitFor()
    if (shots)
      await frozen.screenshot({ path: `${shots}/5-frozen-person-${width}.png` })

    // Unfreeze: the notice goes after a reload.
    await admin.getByRole('button', { name: 'Unfreeze' }).click()
    await admin
      .getByText('Sign-in comes back within about 2 minutes.')
      .waitFor()
    await until(
      async () => !(await db.doc(`frozen_accounts/${bot.uid}`).get()).exists,
    )
    if (shots)
      await admin.screenshot({ path: `${shots}/6-unfrozen-${width}.png` })
    await frozen.reload()
    await frozen.waitForTimeout(1500)
    assert.equal(await frozen.getByText('This account is frozen').count(), 0)
    assert.deepEqual(errors, [])
  })
}
