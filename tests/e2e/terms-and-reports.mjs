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
import { FieldValue, getFirestore } from 'firebase-admin/firestore'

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
// LAUNCH_DATE in src/lib/legalVersion.ts, once for each document.
const AGREED = '2026-12-30+2026-12-30'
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
      // e.g. CHROME_PATH=/usr/bin/google-chrome
      executablePath: process.env.CHROME_PATH,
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
    await page.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )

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
    assert.equal(record.get('version'), AGREED)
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
    const termsButton = footer.getByRole('button', {
      name: 'Terms and privacy',
      exact: true,
    })
    const reportButton = footer.getByRole('button', {
      name: 'Report content or a bug',
      exact: true,
    })
    await termsButton.waitFor()
    await reportButton.waitFor()
    await page.getByText('AI made simple for everyone.').waitFor()
    await footer.scrollIntoViewIfNeeded()
    await shot(page, `${width}-4-footer`)
    await termsButton.click()
    await footer.getByRole('menuitem', { name: 'Terms', exact: true }).click()
    await page.getByRole('heading', { name: 'Terms of Service' }).waitFor()
    await page.getByRole('heading', { name: '21. Contact' }).waitFor()
    await shot(page, `${width}-5-terms`)
    await termsButton.click()
    await footer.getByRole('menuitem', { name: 'Privacy', exact: true }).click()
    await page.getByRole('heading', { name: 'Privacy Policy' }).waitFor()
    await page.getByRole('heading', { name: 'Contact' }).waitFor()
    await shot(page, `${width}-6-privacy`)
    // The tables fit the screen.
    assert.ok(
      (await page.evaluate(() => document.documentElement.scrollWidth)) <=
        width,
      'no sideways scrolling',
    )
    await page.getByRole('table').nth(1).scrollIntoViewIfNeeded()
    await shot(page, `${width}-6b-privacy-table`)

    // 4. Someone already signed in with no agreement, or an older one, is asked.
    const gate = page
      .locator('dialog')
      .filter({ hasText: 'Agree and continue' })
    const agreementRef = db.doc(`users/${uid}/private/terms_agreement`)
    const forget = () =>
      page.evaluate(
        (id) => localStorage.removeItem(`agentlemon.terms-ok.${id}`),
        uid,
      )
    const expectStored = async (version) => {
      for (let attempt = 0; attempt < 40; attempt++) {
        if ((await agreementRef.get()).get('version') === version) return
        await page.waitForTimeout(250)
      }
      assert.fail(`no agreement for ${version}`)
    }

    // Agreed already: opening another page asks nothing.
    await page.goto(`${preview}/about`, { waitUntil: 'load' })
    await page.waitForTimeout(1500)
    assert.equal(await gate.count(), 0)

    await agreementRef.delete()
    await forget()
    await page.reload({ waitUntil: 'load' })
    await gate.waitFor()
    await gate.getByRole('heading', { name: 'Before you continue' }).waitFor()
    await shot(page, `${width}-10-ask-signed-in-member`)
    // The arrows work while the box waits: a new tab from its Terms link goes
    // on to Privacy, back again, and then home, where the box is still asked.
    const [reading] = await Promise.all([
      page.context().waitForEvent('page'),
      gate.getByRole('link', { name: 'Terms of Service' }).click(),
    ])
    await reading.getByRole('heading', { name: 'Terms of Service' }).waitFor()
    const top = reading.getByRole('group', {
      name: 'Terms and Privacy, top',
    })
    await shot(reading, `${width}-21-terms-arrows`)
    await top.getByRole('link', { name: 'Privacy' }).click()
    await reading.getByRole('heading', { name: 'Privacy Policy' }).waitFor()
    await shot(reading, `${width}-22-privacy-arrows`)
    await top.getByRole('link', { name: 'Terms' }).click()
    await reading.getByRole('heading', { name: 'Terms of Service' }).waitFor()
    await top.getByRole('link', { name: 'Privacy' }).click()
    await reading
      .getByRole('group', { name: 'Terms and Privacy, bottom' })
      .getByRole('link', { name: 'Home' })
      .click()
    await reading.getByText('Agree and continue').waitFor()
    assert.equal(new URL(reading.url()).pathname, '/')
    await reading.close()

    await gate.getByRole('button', { name: 'Agree and continue' }).click()
    await gate.getByText('Tick the box to continue.').waitFor()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    assert.ok(await gate.isVisible(), 'Escape does not dismiss it')
    // Both documents stay readable.
    await page.goto(`${preview}/terms`, { waitUntil: 'load' })
    await page.getByRole('heading', { name: 'Terms of Service' }).waitFor()
    await page.waitForTimeout(1500)
    assert.equal(await gate.count(), 0)

    // An older version on record: told it changed.
    await agreementRef.set({
      terms_schema_version: 1,
      version: 'older+older',
      agreed_at: FieldValue.serverTimestamp(),
    })
    await forget()
    await page.goto(`${preview}/about`, { waitUntil: 'load' })
    await gate
      .getByRole('heading', { name: 'Our terms have changed' })
      .waitFor()
    await shot(page, `${width}-11-terms-changed`)
    await gate
      .getByRole('button', { name: 'Delete my account instead' })
      .click()
    const remove = gate.getByRole('button', {
      name: 'Delete my account',
      exact: true,
    })
    await remove.waitFor()
    await remove.scrollIntoViewIfNeeded()
    await shot(page, `${width}-12-delete-instead`)
    await gate.getByRole('checkbox', { name: AGREEMENT }).check()
    await gate.getByRole('button', { name: 'Agree and continue' }).click()
    await gate.waitFor({ state: 'hidden' })
    await expectStored(AGREED)
    await page.reload({ waitUntil: 'load' })
    await page.waitForTimeout(1500)
    assert.equal(await gate.count(), 0)

    // Sign out from the question.
    await agreementRef.delete()
    await forget()
    await page.reload({ waitUntil: 'load' })
    await gate.waitFor()

    // Refusing more than ten minutes after signing in: the fresh sign-in the
    // deletion needs must not ask them to agree.
    await page.clock.setFixedTime(Date.now() + 11 * 60 * 1000)
    await gate
      .getByRole('button', { name: 'Delete my account instead' })
      .click()
    await gate
      .getByRole('button', { name: 'Delete my account', exact: true })
      .click()
    await gate.getByText('You will not be asked to accept the Terms.').waitFor()
    await gate.getByRole('button', { name: 'Sign in again' }).click()
    const again = page.getByRole('dialog', {
      name: 'Sign in to delete your account',
    })
    await again.waitFor()
    assert.equal(await again.getByRole('checkbox').count(), 0)
    await shot(page, `${width}-12b-sign-in-again`)
    await page.clock.setFixedTime(Date.now())
    await again.getByLabel('Email').fill(email)
    await again.getByLabel('Password', { exact: true }).fill(password)
    await again.getByRole('button', { name: 'Sign in', exact: true }).click()
    const fresh = page
      .locator('dialog')
      .filter({ hasText: 'You signed in without agreeing' })
    await fresh
      .getByRole('button', { name: 'Delete my account', exact: true })
      .click()
    await fresh.getByRole('textbox').waitFor()
    assert.equal((await agreementRef.get()).exists, false)
    await fresh.getByRole('button', { name: 'Sign out' }).click()
    await fresh.waitFor({ state: 'hidden' })

    // 5. Refusing the Terms: sign in without the box, only to delete.
    await page.goto(`${preview}/skills/new`, { waitUntil: 'load' })
    await dialog.waitFor()
    await page.getByRole('button', { name: 'Sign in without agreeing' }).click()
    const plain = page.getByRole('dialog', {
      name: 'Sign in to delete your account',
    })
    await plain.waitFor()
    assert.equal(await plain.getByRole('checkbox').count(), 0)
    await shot(page, `${width}-13-sign-in-to-delete`)
    await plain.getByLabel('Email').fill(email)
    await plain.getByLabel('Password', { exact: true }).fill(password)
    await plain.getByRole('button', { name: 'Sign in', exact: true }).click()
    const only = page
      .locator('dialog')
      .filter({ hasText: 'You signed in without agreeing' })
    await only.waitFor()
    assert.equal(await only.getByRole('checkbox').count(), 0)
    assert.equal(
      await only.getByRole('button', { name: 'Agree and continue' }).count(),
      0,
    )
    await shot(page, `${width}-14-delete-only`)
    // It follows to every page, the legal ones included, and across a reload.
    for (const path of ['/terms', '/settings', '/about']) {
      await page.goto(`${preview}${path}`, { waitUntil: 'load' })
      await only.waitFor()
    }
    assert.equal((await agreementRef.get()).exists, false)
    await only
      .getByRole('button', { name: 'Delete my account', exact: true })
      .click()
    await only.getByRole('textbox').fill('DELETE')
    await only
      .getByRole('button', { name: 'Delete my account for good' })
      .click()
    await only.waitFor({ state: 'hidden' })
    assert.ok((await db.doc(`account_deletions/${uid}`).get()).exists)
    await page
      .getByText(/deleted within a day|within a day/i)
      .first()
      .waitFor()
    await shot(page, `${width}-15-delete-requested`)
    assert.equal((await agreementRef.get()).exists, false)

    // 5b. The accept box must answer "Delete my account instead" for everyone:
    // a member deletes right there; the official account and admins, which
    // cannot be erased from the site, are told so instead of seeing nothing.
    for (const kind of ['member', 'official', 'admin']) {
      const who = `${kind}-gate-${width}-${stamp}@example.com`
      const user = await accounts.createUser({
        email: who,
        password,
        emailVerified: true,
      })
      if (kind === 'official')
        await db.doc('official_account/current').set({ uid: user.uid })
      if (kind === 'admin') await db.doc(`admins/${user.uid}`).set({})
      const context = await browser.newContext({ viewport: { width, height } })
      const tab = await context.newPage()
      await tab.addInitScript(() =>
        localStorage.setItem('agentlemon.firstVisit.seen', '1'),
      )
      await tab.goto(`${preview}/skills/new`, { waitUntil: 'load' })
      const form = tab
        .getByRole('dialog')
        .filter({ has: tab.getByRole('checkbox') })
      await form.getByLabel('Email').fill(who)
      await form.getByLabel('Password', { exact: true }).fill(password)
      await form.getByRole('checkbox').check()
      await form.getByRole('button', { name: 'Sign in', exact: true }).click()
      await form.waitFor({ state: 'hidden' })
      const agreement = db.doc(`users/${user.uid}/private/terms_agreement`)
      for (let i = 0; i < 40 && !(await agreement.get()).exists; i++)
        await tab.waitForTimeout(250)
      await agreement.delete()
      await tab.evaluate(
        (id) => localStorage.removeItem(`agentlemon.terms-ok.${id}`),
        user.uid,
      )
      await tab.reload({ waitUntil: 'load' })
      const box = tab
        .locator('dialog')
        .filter({ hasText: 'Agree and continue' })
      await box
        .getByRole('button', { name: 'Delete my account instead' })
        .click()
      if (kind === 'member') {
        await box
          .getByRole('button', { name: 'Delete my account', exact: true })
          .click()
        await box.getByRole('textbox').fill('DELETE')
        await box
          .getByRole('button', { name: 'Delete my account for good' })
          .click()
        await box.waitFor({ state: 'hidden' })
        assert.ok((await db.doc(`account_deletions/${user.uid}`).get()).exists)
      } else {
        await box.getByText(/can’t be deleted from here/).waitFor()
        await box
          .getByText(/can’t be deleted from here/)
          .scrollIntoViewIfNeeded()
        await shot(tab, `${width}-20-cannot-delete-${kind}`)
        assert.ok(await box.isVisible())
        assert.equal(
          (await db.doc(`account_deletions/${user.uid}`).get()).exists,
          false,
        )
      }
      await context.close()
      if (kind === 'official') await db.doc('official_account/current').delete()
    }

    // 6. A signed-out visitor reports content and gets a number.
    const guest = await browser.newPage({ viewport: { width, height } })
    await guest.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    await guest.goto(`${preview}/`, { waitUntil: 'load' })
    await guest
      .locator('footer')
      .getByRole('button', { name: 'Report content or a bug', exact: true })
      .click()
    await guest
      .locator('footer')
      .getByRole('menuitem', { name: 'Report content', exact: true })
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

    // Signed out, every item and profile still has a Report link that fills
    // in the address.
    for (const path of [
      '/agents/academic-paper-synthesizer',
      `/skills/binomial-option-pricing`,
      `/councils/bug-fix-council`,
      '/u/agentlemon',
    ]) {
      await guest.goto(`${preview}${path}`, { waitUntil: 'load' })
      const link = guest.getByRole('link', { name: 'Report', exact: true })
      await link.first().waitFor()
      await link.first().scrollIntoViewIfNeeded()
      await shot(guest, `${width}-19-report-link-${path.split('/')[1]}`)
      await link.first().click()
      await guest.getByRole('heading', { name: 'Report content' }).waitFor()
      const filled = await guest.getByLabel(/Where is it/).inputValue()
      assert.ok(filled.startsWith(`${preview}${path}`), filled)
    }

    // 7. An intimate image: only the address is asked for.
    await guest.goto(`${preview}/report-content`, { waitUntil: 'load' })
    await guest.reload({ waitUntil: 'load' })
    await guest.getByLabel(/What is the problem/).selectOption('intimate-image')
    assert.equal(await guest.getByLabel(/Details/).count(), 0)
    await guest.getByLabel(/Where is it/).fill(`${preview}/skills/other-skill`)
    // Each of the three required things stops it until it is there.
    const send = guest.getByRole('button', { name: 'Send report' })
    await send.click()
    await guest.getByRole('alert').filter({ hasText: 'email' }).waitFor()
    await guest.getByLabel(/Your email/).fill('person@example.com')
    await send.click()
    await guest.getByRole('alert').filter({ hasText: 'full name' }).waitFor()
    await guest.getByLabel(/Your signature/).fill('A Person')
    await send.click()
    await guest.getByRole('alert').filter({ hasText: 'statement' }).waitFor()
    await guest.getByRole('checkbox', { name: /good faith/ }).check()
    await shot(guest, `${width}-16-intimate-report`)
    await send.click()
    const urgent = (await guest.getByTestId('report-number').innerText()).slice(
      2,
    )
    const report = await db.doc(`content_reports/${urgent}`).get()
    assert.equal(report.get('reason'), 'intimate-image')
    assert.equal(report.get('details'), '')
    assert.equal(report.get('signature'), 'A Person')
    assert.equal(report.get('goodFaith'), true)

    // 8. The admin inbox lists it first and marks it, above a newer report.
    await db
      .doc(`content_reports/ZZZZ${stamp.slice(-4).replace(/[01]/g, '2')}`)
      .set({
        reason: 'spam',
        location: 'a newer report',
        details: '',
        contactEmail: '',
        pagePath: '/report-content',
        status: 'new',
        createdAt: FieldValue.serverTimestamp(),
      })
    const adminEmail = `admin-${width}-${stamp}@example.com`
    const admin = await accounts.createUser({
      email: adminEmail,
      password,
      emailVerified: true,
    })
    await db.doc(`admins/${admin.uid}`).set({})
    await db.doc(`users/${admin.uid}/private/terms_agreement`).set({
      terms_schema_version: 1,
      version: AGREED,
      agreed_at: FieldValue.serverTimestamp(),
    })
    const desk = await browser.newPage({ viewport: { width, height } })
    await desk.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    await desk.goto(`${preview}/skills/new`, { waitUntil: 'load' })
    const entry = desk
      .getByRole('dialog')
      .filter({ has: desk.getByRole('checkbox') })
    await entry.getByLabel('Email').fill(adminEmail)
    await entry.getByLabel('Password', { exact: true }).fill(password)
    await entry.getByRole('checkbox').check()
    await entry.getByRole('button', { name: 'Sign in', exact: true }).click()
    await entry.waitFor({ state: 'hidden' })
    await desk.goto(`${preview}/admin/content-reports`, { waitUntil: 'load' })
    const first = desk.getByRole('article').first()
    await first
      .getByText(/Urgent: intimate image without consent · 4[78]h \d+m left/)
      .waitFor()
    await shot(desk, `${width}-17-admin-urgent`)
    // The bell tells an admin, whatever page they are on.
    await desk.goto(`${preview}/about`, { waitUntil: 'load' })
    await desk.getByRole('button', { name: /^Updates, \d+ new/ }).click()
    await desk
      .getByText(/Urgent removal request · 4[78]h \d+m left/)
      .first()
      .waitFor()
    await shot(desk, `${width}-18-admin-bell`)
  })
}
