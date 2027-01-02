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
  return { uid, handle, email: `${handle}@example.com` }
}

async function signIn(page, email) {
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
}

for (const width of [1440, 375]) {
  test(`A listed test account starts over at every sign-in, ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const admin = await person(`admin-${stamp}`, 'Admin Person')
    await db.doc(`admins/${admin.uid}`).set({})
    const tester = await person(`tester-${stamp}`, 'Tester Person')
    const fan = await person(`fan-${stamp}`, 'Fan Person')
    await db.doc(`profile_details/${tester.uid}`).set({
      bio: 'old',
      links: [],
      banner: 'theme',
      avatar: 'bolt',
      updated_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`users/${tester.uid}/private/stacks`).set({ x: 1 })
    await db.doc(`users/${tester.uid}/followers/${fan.uid}`).set({
      follower_uid: fan.uid,
      target_uid: tester.uid,
      status: 'active',
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`users/${fan.uid}/followers/${tester.uid}`).set({
      follower_uid: tester.uid,
      target_uid: fan.uid,
      status: 'active',
      created_at: FieldValue.serverTimestamp(),
    })
    const errors = []

    // The admin lists the account.
    const adminPage = await browser.newPage({
      viewport: { width, height: 900 },
    })
    adminPage.setDefaultTimeout(12000)
    adminPage.on('pageerror', (e) => errors.push(e.message))
    await signIn(adminPage, admin.email)
    await termsSaved(adminPage)
    // The first-visit prompt would sit over the button for a few seconds.
    await adminPage.evaluate(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    await adminPage.goto(`${preview}/settings?section=testaccounts`)
    await adminPage.getByText('Your test accounts').waitFor()
    await adminPage.getByLabel('Add a test account').fill(tester.email)
    if (shots)
      await adminPage.screenshot({
        path: `${shots}/admin-card-${width}.png`,
        fullPage: true,
      })
    await adminPage.getByRole('button', { name: 'Add test account' }).click()
    await adminPage.getByText(tester.email, { exact: true }).waitFor()
    if (shots)
      await adminPage.screenshot({
        path: `${shots}/admin-card-listed-${width}.png`,
        fullPage: true,
      })

    // A person who is not an admin never sees the tab.
    const fanPage = await browser.newPage({ viewport: { width, height: 900 } })
    fanPage.setDefaultTimeout(12000)
    await signIn(fanPage, fan.email)
    await termsSaved(fanPage)
    await fanPage.goto(`${preview}/settings`)
    await fanPage.getByRole('link', { name: 'Appearance' }).waitFor()
    assert.equal(
      await fanPage.getByRole('link', { name: /test accounts/ }).count(),
      0,
    )

    // The test account signs in: the page reloads clean and welcomes it.
    const mine = await browser.newPage({ viewport: { width, height: 900 } })
    mine.setDefaultTimeout(20000)
    mine.on('pageerror', (e) => errors.push(e.message))
    await signIn(mine, tester.email)
    // The welcome can show before the wipe ends, so wait for the wipe itself.
    for (let i = 0; i < 60; i += 1) {
      const listed = await db.doc(`test_accounts/${tester.email}`).get()
      if (listed.data()?.wiped_at) break
      await mine.waitForTimeout(250)
    }
    await mine.waitForLoadState('load')
    await mine.waitForTimeout(1000)
    await mine.locator('dialog[open]').waitFor()
    if (shots) await mine.screenshot({ path: `${shots}/welcome-${width}.png` })
    assert.equal((await db.doc(`users/${tester.uid}`).get()).exists, false)
    assert.equal((await db.doc(`handles/${tester.handle}`).get()).exists, false)
    assert.equal(
      (await db.doc(`profile_details/${tester.uid}`).get()).exists,
      false,
    )
    assert.equal(
      (await db.doc(`users/${tester.uid}/private/stacks`).get()).exists,
      false,
    )
    assert.equal(
      (await db.doc(`users/${tester.uid}/followers/${fan.uid}`).get()).exists,
      false,
    )
    assert.equal(
      (await db.doc(`users/${fan.uid}/followers/${tester.uid}`).get()).exists,
      false,
    )
    const entry = (await db.doc(`test_accounts/${tester.email}`).get()).data()
    assert.equal(entry.mode, 'always')
    assert.ok(entry.wiped_at)

    // An ordinary reload of the same session does not wipe again.
    await db.doc(`users/${tester.uid}`).set({
      handle: tester.handle,
      display_name: 'Back again',
      avatar_url: null,
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`handles/${tester.handle}`).set({ uid: tester.uid })
    await mine.reload()
    await mine.waitForTimeout(2500)
    assert.equal((await db.doc(`users/${tester.uid}`).get()).exists, true)
    assert.deepEqual(errors, [])
  })
}
