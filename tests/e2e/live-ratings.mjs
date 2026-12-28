// Run against the emulator preview with Auth and Firestore emulators running.
// Two browser windows: one signs in, likes and comments; the other is signed
// out, never reloads, and must see both within a few seconds.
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
const shots = process.env.AGENTLEMON_SHOTS || ''
const skillId = process.env.AGENTLEMON_SKILL || 'binomial-option-pricing'
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const accounts = getAuth(app)
const db = getFirestore(app)
const password = 'a-practice-password'

for (const width of [1440, 375]) {
  test(`A like and a comment reach a second window by themselves, ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const handle = `fan-${stamp}`
    const { uid } = await accounts.createUser({
      email: `${handle}@example.com`,
      password,
      emailVerified: true,
    })
    await db.doc(`users/${uid}`).set({
      handle,
      display_name: 'Fan Person',
      avatar_url: null,
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`handles/${handle}`).set({ uid })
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
    const watcher = await browser.newPage({ viewport })
    await watcher.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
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
    await voter.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    await voter.goto(`${preview}/skills/new`)
    await voter.locator('input[type=email]').fill(`${handle}@example.com`)
    await voter.locator('input[type=password]').fill(password)
    await voter.locator('button[type=submit]').click()
    await voter.locator('input[type=email]').waitFor({ state: 'detached' })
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

    // The signed-out window never reloads.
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

    // Taking the like back shows up too.
    await voter.getByRole('button', { name: 'Thumbs up, 8' }).click()
    await watcher
      .getByRole('button', { name: 'Thumbs up, 7' })
      .waitFor({ timeout: 8000 })
  })
}
