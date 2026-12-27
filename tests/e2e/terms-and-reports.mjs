// Run against fresh Auth and Firestore emulators and an emulator preview
// (npm run emulators, npm run build:emulator, npx vite preview --port 4173).
// Checks the sign-in tick box, the stored agreement, the Terms and Privacy
// pages, the footer links and a signed-out content report. Shots go to
// AGENTLEMON_SHOTS when it is set.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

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
const AGREEMENT =
  /I'm 13 or older, I agree to the Terms of Service, and I've read the Privacy Policy\./

async function dismissWelcome(page) {
  const later = page.getByRole('button', { name: 'Not now' })
  if (await later.isVisible().catch(() => false)) await later.click()
}

async function shot(page, name) {
  if (shots) await page.screenshot({ path: `${shots}/${name}.png` })
}

for (const width of [1440, 375]) {
  const height = width === 1440 ? 900 : 812
  test(`sign-in tick box, agreement record, legal pages and report at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-6)
    const email = `member-${width}-${stamp}@example.com`
    const { uid } = await accounts.createUser({
      email,
      password,
      emailVerified: true,
    })
    const page = await browser.newPage({ viewport: { width, height } })

    // 1. The box is on sign-in and sign-up, and nothing works until it is ticked.
    await page.goto(`${preview}/skills/new`, { waitUntil: 'load' })
    const dialog = page
      .getByRole('dialog')
      .filter({ has: page.getByRole('checkbox') })
    await dialog.waitFor()
    const box = dialog.getByRole('checkbox', { name: AGREEMENT })
    await box.waitFor()
    assert.equal(await box.isChecked(), false)
    await shot(page, `${width}-1-sign-in-box`)

    await dialog.getByLabel('Email').fill(email)
    await dialog.getByLabel('Password', { exact: true }).fill(password)
    await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
    await dialog.getByText(/Tick the box to continue/).waitFor()
    await shot(page, `${width}-2-sign-in-needs-tick`)
    // Google is blocked the same way.
    await dialog.getByRole('button', { name: 'Continue with Google' }).click()
    assert.ok(await dialog.getByText(/Tick the box to continue/).isVisible())

    await dialog.getByRole('button', { name: 'Create an account' }).click()
    await dialog.getByRole('checkbox', { name: AGREEMENT }).waitFor()
    await shot(page, `${width}-3-sign-up-box`)
    await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()

    // 2. Ticked: signs in, and the record is stored for this person only.
    await dialog.getByRole('checkbox', { name: AGREEMENT }).check()
    await dialog.getByLabel('Email').fill(email)
    await dialog.getByLabel('Password', { exact: true }).fill(password)
    await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    let record
    for (let attempt = 0; attempt < 40 && !record?.exists; attempt++) {
      record = await db.doc(`users/${uid}/private/terms_agreement`).get()
      if (!record.exists) await page.waitForTimeout(250)
    }
    assert.ok(record.exists, 'agreement record was written')
    assert.equal(record.get('terms_schema_version'), 1)
    assert.equal(record.get('version'), 'draft')
    assert.ok(
      Math.abs(record.get('agreed_at').toMillis() - Date.now()) < 60_000,
      'agreed_at is the server time',
    )
    // The profile document got no new field.
    const profile = (await db.doc(`users/${uid}`).get()).data() ?? {}
    assert.ok(!Object.keys(profile).some((key) => /terms|agree/i.test(key)))

    // 3. Footer links on a normal page, then the two pages.
    await page.goto(`${preview}/about`, { waitUntil: 'load' })
    await dismissWelcome(page)
    const footer = page.locator('footer')
    for (const name of ['Terms', 'Privacy', 'Report content'])
      assert.ok(
        await footer.getByRole('link', { name, exact: true }).isVisible(),
        name,
      )
    await footer.scrollIntoViewIfNeeded()
    await shot(page, `${width}-4-footer`)
    await footer.getByRole('link', { name: 'Terms', exact: true }).click()
    await page.getByRole('heading', { name: 'Terms of Service' }).waitFor()
    await page.getByText(/placeholder page/i).waitFor()
    await shot(page, `${width}-5-terms`)
    await footer.getByRole('link', { name: 'Privacy', exact: true }).click()
    await page.getByRole('heading', { name: 'Privacy Policy' }).waitFor()
    await shot(page, `${width}-6-privacy`)

    // 4. A signed-out visitor reports content and gets a number.
    const guest = await browser.newPage({ viewport: { width, height } })
    await guest.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    await guest.goto(`${preview}/`, { waitUntil: 'load' })
    await guest
      .locator('footer')
      .getByRole('link', { name: 'Report content' })
      .click()
    await guest.getByRole('heading', { name: 'Report content' }).waitFor()
    await guest.getByRole('button', { name: 'Send report' }).click()
    await guest.getByRole('alert').waitFor()
    await shot(guest, `${width}-7-report-needs-location`)
    await guest.getByLabel(/Where is it/).fill(`${preview}/skills/some-skill`)
    await guest.getByLabel(/Details/).fill('Practice report')
    await shot(guest, `${width}-8-report-form`)
    await guest.getByRole('button', { name: 'Send report' }).click()
    const numberText = await guest.getByTestId('report-number').innerText()
    assert.match(numberText, /^R-[2-9A-HJKMNP-TV-Z]{8}$/)
    await shot(guest, `${width}-9-report-sent`)
    const stored = await db.doc(`content_reports/${numberText.slice(2)}`).get()
    assert.ok(stored.exists)
    assert.equal(stored.get('status'), 'new')
    assert.equal(stored.get('uid'), undefined)
    assert.equal(stored.get('reason'), 'harmful')
  })
}
