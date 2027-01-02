// Run against the emulator preview with Auth and Firestore emulators running.
// Someone signs up, is asked to confirm, confirms somewhere else, and can then
// vote, comment, follow and save without signing in again.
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
const accounts = getAuth(initializeApp({ projectId: 'demo-agentlemon' }))
const db = getFirestore()
const password = 'a-practice-password'

async function newAccount(prefix, emailVerified) {
  const handle = `${prefix}-${String(Date.now()).slice(-7)}`
  const email = `${handle}@example.com`
  const { uid } = await accounts.createUser({ email, password, emailVerified })
  await db.doc(`users/${uid}`).set({
    handle,
    display_name: 'Practice Person',
    avatar_url: null,
    created_at: FieldValue.serverTimestamp(),
  })
  await db.doc(`handles/${handle}`).set({ uid })
  return { uid, handle, email }
}

async function open(t, width, email) {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
  t.after(() => browser.close())
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: 2,
  })
  await context.addInitScript(() =>
    localStorage.setItem('agentlemon.firstVisit.seen', '1'),
  )
  const page = await context.newPage()
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
  return page
}

const seedSkill = () =>
  db.doc(`skills/${skillId}`).set({
    visibility: 'public',
    review_status: 'approved',
    owner_uid: 'someone-else',
    id: skillId,
    stats: { thumbs_up: 7, thumbs_down: 1, updated_at: '2026-12-01T00:00:00Z' },
  })
const voteOf = (uid) => db.doc(`skills/${skillId}/votes/${uid}`).get()

/** Vote, comment, Save and Follow on a page that has not signed in again. */
async function everythingWorks(page, me, other) {
  await page.getByRole('button', { name: /^Thumbs up/ }).click()
  await page.getByRole('button', { name: 'Thumbs up, 8' }).waitFor()
  // The count moves before the write lands; the button is disabled until then.
  await page.locator('button[title="Remove your thumbs up"]:enabled').waitFor()
  assert.equal((await voteOf(me.uid)).get('value'), 'up')

  await page.locator('#comment-textarea').fill(`Works ${me.handle}`)
  await page.getByRole('button', { name: /post comment/i }).click()
  await page
    .getByRole('list', { name: 'Comments' })
    .getByText(`Works ${me.handle}`)
    .waitFor()

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  const menu = page.getByRole('group', { name: 'Save this skill' })
  await menu.waitFor()
  await menu.getByRole('button', { name: /^Save/ }).click()
  await page.getByRole('button', { name: 'Saved', exact: true }).waitFor()

  await page.goto(`${preview}/u/${other.handle}`)
  await page.getByRole('button', { name: 'Follow', exact: true }).click()
  await page.getByRole('button', { name: 'Following' }).waitFor()
}

for (const width of [1440, 375]) {
  const shoot = (page, name) =>
    shots && page.screenshot({ path: `${shots}/${name}-${width}.png` })

  test(`Unconfirmed: asked to confirm. Confirmed elsewhere: works at once, ${width}px`, async (t) => {
    await seedSkill()
    const other = await newAccount('other', true)
    const me = await newAccount('new', false)
    const page = await open(t, width, me.email)
    await page.goto(`${preview}/skills/${skillId}`)
    await page.locator('button[title="Thumbs up"]').click()
    await page.getByText('Confirm your email to vote.').waitFor()
    await page.getByRole('button', { name: 'Thumbs up, 7' }).waitFor()
    assert.equal((await voteOf(me.uid)).exists, false)
    await shoot(page, '1-vote-asks')
    await page.getByRole('button', { name: 'Send it again' }).click()
    await page.getByText('Sent. Check your inbox').waitFor()

    await page.locator('#comment-textarea').fill('Too early')
    await page.getByRole('button', { name: /post comment/i }).click()
    await page.getByText('Confirm your email to comment.').waitFor()
    await page.locator('#comment-textarea').scrollIntoViewIfNeeded()
    await shoot(page, '2-comment-asks')

    // Confirmed on another device; this window never loses focus or reloads.
    await accounts.updateUser(me.uid, { emailVerified: true })
    await everythingWorks(page, me, other)
    await shoot(page, '3-follow-works')
  })

  test(`Coming back to the window clears the notice by itself, ${width}px`, async (t) => {
    const me = await newAccount('back', false)
    const page = await open(t, width, me.email)
    const notice = page.getByText('Confirm your email before you save')
    await notice.waitFor()
    await accounts.updateUser(me.uid, { emailVerified: true })
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await notice.waitFor({ state: 'detached' })
  })

  test(`A reload after confirming works at once, ${width}px`, async (t) => {
    await seedSkill()
    const other = await newAccount('other', true)
    const me = await newAccount('reload', false)
    const page = await open(t, width, me.email)
    await page.getByText('Confirm your email before you save').waitFor()
    await accounts.updateUser(me.uid, { emailVerified: true })
    await page.goto(`${preview}/skills/${skillId}`)
    await page.locator('button[title="Thumbs up"]').waitFor()
    await everythingWorks(page, me, other)
  })
}
