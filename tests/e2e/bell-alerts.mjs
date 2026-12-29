// Run against the emulator preview with Auth and Firestore emulators running.
// A person with a liked skill (this browser last saw an older version) and a
// pending follow request opens the bell: two alerts, Approve, Dismiss.
// Shots go to AGENTLEMON_SHOTS.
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
const skillId = 'binomial-option-pricing'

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
  return uid
}

for (const width of [1440, 375]) {
  test(`Liked update and follow request in the bell at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-6)
    const handle = `alerts-${width}-${stamp}`
    const uid = await person(handle, 'Alert Person')
    const asker = await person(`asker-${width}-${stamp}`, 'Sam Asker')
    await db.doc(`account_privacy/${uid}`).set({ private: true })
    await db.doc(`users/${uid}/followers/${asker}`).set({
      follower_uid: asker,
      target_uid: uid,
      status: 'pending',
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`liked/${uid}`).set({
      items: [`skill:${skillId}`],
      visibility: 'private',
      updated_at: FieldValue.serverTimestamp(),
    })
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    await db.doc(`users/${uid}/private/bell_seen`).set({
      bell_seen_schema_version: 1,
      saved: { [`skill:${skillId}`]: '0.0.1' },
      first_seen: {},
      updated_at: '2026-12-13T00:00:00.000Z',
    })
    await context.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))

    await page.goto(`${preview}/skills/new`)
    await page.locator('input[type=email]').fill(`${handle}@example.com`)
    await page.locator('input[type=password]').fill(password)
    await page.locator('button[type=submit]').click()
    await page.locator('input[type=email]').waitFor({ state: 'detached' })

    await page.goto(`${preview}/skills/${skillId}`)
    const bell = page.getByRole('button', { name: 'Updates, 2 new' })
    await bell.waitFor()
    await bell.click()
    const panel = page.getByRole('dialog', { name: 'Updates' })
    await panel.getByText('follow request').waitFor()
    await panel.getByText('A skill you liked was updated').waitFor()
    assert.ok(await panel.getByText('Sam Asker').isVisible())
    // Newest first: the request was made just now, the skill was updated earlier.
    const order = await panel.locator('li').allInnerTexts()
    assert.match(order[0], /follow request/)
    assert.match(order[1], /you liked was updated/)
    const record = await db.doc(`users/${uid}/private/bell_seen`).get()
    assert.ok(record.data().first_seen[`skill:${skillId}@1.0.1`])
    if (shots)
      await page.screenshot({ path: `${shots}/bell-alerts-${width}.png` })

    await panel.getByRole('button', { name: 'Approve' }).click()
    await panel.getByText('follow request').waitFor({ state: 'detached' })
    const follow = await db.doc(`users/${uid}/followers/${asker}`).get()
    assert.equal(follow.data().status, 'active')

    await panel.getByRole('button', { name: 'Dismiss' }).click()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
    assert.deepEqual(errors, [])
  })
}

for (const width of [1440, 375]) {
  test(`New follower alert on a public account at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-6)
    const handle = `pubfol-${width}-${stamp}`
    const uid = await person(handle, 'Public Person')
    const fan = await person(`fan-${width}-${stamp}`, 'Fran Fan')
    await db.doc(`users/${uid}/followers/${fan}`).set({
      follower_uid: fan,
      target_uid: uid,
      status: 'active',
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`users/${uid}/private/bell_seen`).set({
      bell_seen_schema_version: 1,
      saved: {},
      first_seen: { 'followers-seen': '2026-12-01T00:00:00.000Z' },
      updated_at: '2026-12-13T00:00:00.000Z',
    })
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    })
    await context.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    await page.goto(`${preview}/skills/new`)
    await page.locator('input[type=email]').fill(`${handle}@example.com`)
    await page.locator('input[type=password]').fill(password)
    await page.locator('button[type=submit]').click()
    await page.locator('input[type=email]').waitFor({ state: 'detached' })
    await page.goto(`${preview}/skills/${skillId}`)
    const bell = page.getByRole('button', { name: 'Updates, 1 new' })
    await bell.waitFor()
    await bell.click()
    const panel = page.getByRole('dialog', { name: 'Updates' })
    await panel.getByText('new follower', { exact: true }).waitFor()
    await panel.getByText('Fran Fan').waitFor()
    if (shots)
      await page.screenshot({ path: `${shots}/bell-follower-${width}.png` })
    await panel.getByRole('button', { name: 'Dismiss' }).click()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
  })
}
