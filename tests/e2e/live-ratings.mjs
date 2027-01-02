// Run against the emulator preview with Auth and Firestore emulators running.
// Three browser windows: one signs in, likes and comments; a second signed-in
// window never reloads and must see both within a few seconds; a signed-out
// window keeps the static copy and must never talk to Firestore.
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
const skillId = process.env.AGENTLEMON_SKILL || 'binomial-option-pricing'
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const accounts = getAuth(app)
const db = getFirestore(app)
const password = 'a-practice-password'

async function newAccount(prefix, stamp) {
  const handle = `${prefix}-${stamp}`
  const { uid } = await accounts.createUser({
    email: `${handle}@example.com`,
    password,
    emailVerified: true,
  })
  await db.doc(`users/${uid}`).set({
    handle,
    display_name: 'Practice Person',
    avatar_url: null,
    created_at: FieldValue.serverTimestamp(),
  })
  await db.doc(`handles/${handle}`).set({ uid })
  return handle
}

async function signIn(page, handle) {
  await page.addInitScript(() =>
    localStorage.setItem('agentlemon.firstVisit.seen', '1'),
  )
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(`${handle}@example.com`)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
}

for (const width of [1440, 375]) {
  test(`A like and a comment reach a second window by themselves, ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const handle = await newAccount('fan', stamp)
    const watcherHandle = await newAccount('watch', stamp)
    // The live copy of a published item, as the hourly export keeps it.
    await db.doc(`skills/${skillId}`).set({
      visibility: 'public',
      review_status: 'approved',
      owner_uid: 'someone-else',
      id: skillId,
      stats: {
        thumbs_up: 7,
        thumbs_down: 1,
        updated_at: '2026-12-01T00:00:00Z',
      },
    })

    const note = `Works well for me ${stamp}`
    const viewport = { width, height: 900 }
    // The signed-out window: static numbers, and no Firestore traffic at all.
    const visitor = await browser.newPage({ viewport })
    const firestoreCalls = []
    visitor.on('request', (r) => {
      if (/:8080|firestore\.googleapis/.test(r.url()))
        firestoreCalls.push(r.url())
    })
    await visitor.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    await visitor.goto(`${preview}/skills/${skillId}`)
    await visitor.getByRole('button', { name: /^Thumbs up/ }).waitFor()
    const staticLabel = await visitor
      .getByRole('button', { name: /^Thumbs up/ })
      .getAttribute('aria-label')

    const watcher = await browser.newPage({ viewport })
    await signIn(watcher, watcherHandle)
    await watcher.goto(`${preview}/skills/${skillId}`)
    await watcher.getByRole('button', { name: /^Thumbs up/ }).waitFor()
    // Static numbers first, then the live ones replace them.
    await watcher
      .getByRole('button', { name: 'Thumbs up, 7' })
      .waitFor({ timeout: 10000 })
    if (shots)
      await watcher.screenshot({
        path: `${shots}/1-watcher-before-${width}.png`,
        fullPage: true,
      })

    const voter = await browser.newPage({ viewport })
    await signIn(voter, handle)
    await voter.goto(`${preview}/skills/${skillId}`)
    // Wait until the page knows the person is signed in before voting.
    await voter.locator('button[title="Thumbs up"]').waitFor()
    await voter.getByRole('button', { name: /^Thumbs up/ }).click()
    await voter.getByRole('button', { name: 'Thumbs up, 8' }).waitFor()
    await voter.locator('#comment-textarea').fill(note)
    await voter.getByRole('button', { name: /post comment/i }).click()
    await voter
      .getByRole('list', { name: 'Comments' })
      .getByText(note)
      .waitFor()

    // The second signed-in window never reloads.
    await watcher
      .getByRole('button', { name: 'Thumbs up, 8' })
      .waitFor({ timeout: 8000 })
    await watcher
      .getByRole('list', { name: 'Comments' })
      .getByText(note)
      .waitFor({ timeout: 8000 })
    await watcher.getByText(`@${handle}`).first().waitFor()
    if (shots) {
      await watcher
        .getByRole('list', { name: 'Comments' })
        .getByText(note)
        .scrollIntoViewIfNeeded()
      await watcher.screenshot({
        path: `${shots}/2-watcher-after-${width}.png`,
        fullPage: true,
      })
    }

    // The signed-out window still shows the static copy and read nothing.
    await visitor.waitForTimeout(3000)
    assert.equal(
      await visitor
        .getByRole('button', { name: /^Thumbs up/ })
        .getAttribute('aria-label'),
      staticLabel,
    )
    assert.notEqual(staticLabel, 'Thumbs up, 7')
    assert.notEqual(staticLabel, 'Thumbs up, 8')
    assert.equal(
      await visitor.getByText(note).count(),
      0,
      'a signed-out visitor sees no live comment',
    )
    assert.deepEqual(firestoreCalls, [])
    if (shots)
      await visitor.screenshot({
        path: `${shots}/3-signed-out-static-${width}.png`,
        fullPage: true,
      })

    // Taking the like back shows up too.
    await voter.getByRole('button', { name: 'Thumbs up, 8' }).click()
    await watcher
      .getByRole('button', { name: 'Thumbs up, 7' })
      .waitFor({ timeout: 8000 })
  })
}
