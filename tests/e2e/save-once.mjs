// Run against the emulator preview with Auth and Firestore emulators running.
// Save remembers earlier saves after a reload and on another device, a second
// press never makes a second copy, and "Save both" still keeps two.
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
const accounts = getAuth(initializeApp({ projectId: 'demo-agentlemon' }))
const db = getFirestore()
const password = 'a-practice-password'
const SKILL = 'lbo-model'
const PAGES = {
  skill: `/skills/${SKILL}`,
  agent: '/agents/bug-reproduction-coach',
  council: '/councils/bug-fix-council',
}

async function newAccount(prefix) {
  const handle = `${prefix}-${String(Date.now()).slice(-7)}`
  const email = `${handle}@example.com`
  const { uid } = await accounts.createUser({
    email,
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
  return { uid, email }
}

async function open(t, width, email) {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
  t.after(() => browser.close())
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: 2,
    serviceWorkers: 'block',
  })
  await context.addInitScript(() =>
    localStorage.setItem('agentlemon.firstVisit.seen', '1'),
  )
  const page = await context.newPage()
  if (!email) return page
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
  return page
}

const saveButton = (page) =>
  page.getByRole('button', { name: 'Save', exact: true })
const savedButton = (page) =>
  page.getByRole('button', { name: 'Saved', exact: true })

async function press(page, kind) {
  await saveButton(page).click()
  const menu = page.getByRole('group', { name: `Save this ${kind}` })
  await menu.getByRole('button', { name: 'Save', exact: true }).click()
  await savedButton(page).waitFor()
}

/** Private items this person owns, by collection. */
async function owned(uid) {
  const [skills, agents, councils] = await Promise.all(
    ['skills', 'agents', 'councils'].map(async (name) => {
      const found = await db
        .collection(name)
        .where('owner_uid', '==', uid)
        .get()
      return found.docs.map((entry) => entry.id)
    }),
  )
  return { skills, agents, councils }
}
const counts = async (uid) =>
  Object.values(await owned(uid)).map((list) => list.length)

for (const width of [1440, 375]) {
  const shoot = (page, name) =>
    shots && page.screenshot({ path: `${shots}/${name}-${width}.png` })

  test(`Saved survives a reload and another device, ${width}px`, async (t) => {
    const me = await newAccount('save')
    const page = await open(t, width, me.email)
    // A second device that opened the pages before anything was saved.
    const stale = await open(t, width, me.email)
    await stale.goto(preview + PAGES.skill)
    await saveButton(stale).waitFor()

    for (const [kind, path] of Object.entries(PAGES)) {
      await page.goto(preview + path)
      await press(page, kind)
      const before = await counts(me.uid)
      await page.reload()
      await savedButton(page).waitFor()
      assert.equal(await savedButton(page).isDisabled(), true)
      await page.getByText('Your copy is in My items.').waitFor()
      await shoot(page, `after-reload-${kind}`)
      assert.deepEqual(await counts(me.uid), before)
    }
    const all = await counts(me.uid)

    // The page left open: it still says Save, and pressing it copies nothing.
    await press(stale, 'skill')
    await stale.getByText('no second copy was made').waitFor()
    await shoot(stale, 'pressed-on-second-device')
    assert.deepEqual(await counts(me.uid), all)
    await stale.goto(preview + PAGES.agent)
    await savedButton(stale).waitFor()
  })

  test(`Deleting the copy brings Save back, ${width}px`, async (t) => {
    const me = await newAccount('gone')
    const page = await open(t, width, me.email)
    await page.goto(preview + PAGES.skill)
    await press(page, 'skill')
    const [id] = (await owned(me.uid)).skills
    // The record is left behind, as when tidying it up fails.
    await db.doc(`skills/${id}`).delete()
    await page.reload()
    await saveButton(page).waitFor()
    await page.waitForTimeout(2000)
    assert.equal(await savedButton(page).count(), 0)
    await press(page, 'skill')
    assert.equal((await owned(me.uid)).skills.length, 1)
  })

  test(`A council member's own page remembers too, ${width}px`, async (t) => {
    const me = await newAccount('member')
    const page = await open(t, width, me.email)
    const council = await (
      await fetch(`${preview}/councils/bug-fix-council/1.0.0.json`)
    ).json()
    const { kind, id, version } = council.members[0].ref
    const path = `${preview}/councils/member/${kind}/${id}/${version}`
    await page.goto(path)
    await saveButton(page).click()
    await savedButton(page).waitFor()
    await page.reload()
    await savedButton(page).waitFor()
    assert.equal((await owned(me.uid))[`${kind}s`].length, 1)
  })

  test(`Save both still keeps two copies, ${width}px`, async (t) => {
    const me = await newAccount('both')
    const page = await open(t, width, me.email)
    await page.goto(preview + PAGES.skill)
    await press(page, 'skill')
    // The author publishes a new version.
    const index = await (await fetch(`${preview}/skills.json`)).json()
    const entry = index.skills.find((skill) => skill.id === SKILL)
    const old = await (
      await fetch(`${preview}/skills/${SKILL}/${entry.version}.json`)
    ).json()
    entry.version = '9.0.0'
    await page.route(/\/skills\.json(\?|$)/, (r) => r.fulfill({ json: index }))
    await page.route(/\/skills\/lbo-model\/9\.0\.0\.json/, (r) =>
      r.fulfill({ json: { ...old, version: '9.0.0' } }),
    )
    await page.goto(preview)
    await page.getByRole('button', { name: /updates|notifications/i }).click()
    const notices = page.locator('li', { hasText: 'changed the original' })
    await notices.first().waitFor()
    assert.equal(await notices.count(), 1, 'one notice per change')
    await shoot(page, 'bell-once')
    await notices.getByRole('button', { name: 'Save both' }).click()
    await page.getByText('as a new copy').waitFor()
    assert.equal((await owned(me.uid)).skills.length, 2)
    await page.goto(preview + PAGES.skill)
    await savedButton(page).waitFor()
  })
}

test('Signed-out visitors download no Firestore code', async (t) => {
  const page = await open(t, 1440)
  const scripts = []
  page.on('request', (request) => {
    if (/firestore|firebase|savedCopiesStore/i.test(request.url()))
      scripts.push(request.url())
  })
  for (const path of Object.values(PAGES)) {
    await page.goto(preview + path)
    await saveButton(page).waitFor()
    await page.waitForTimeout(1500)
  }
  assert.deepEqual(scripts, [])
})
