// Run against the emulator preview with Auth and Firestore emulators running.
// Deleting a skill retires its web address: the same name made again, by the
// same person or someone else, is offered and saved at a different one.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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

async function newAccount(prefix) {
  const handle = `${prefix}${String(Date.now()).slice(-6)}`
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
  return { uid, email, handle }
}

async function open(t, width, person) {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
  t.after(() => browser.close())
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    deviceScaleFactor: 2,
    serviceWorkers: 'block',
  })
  await context.addInitScript(() => {
    localStorage.setItem('agentlemon.firstVisit.seen', '1')
    localStorage.setItem('agentlemon.cookies', 'essential')
  })
  const page = await context.newPage()
  page.on('dialog', (dialog) => void dialog.accept())
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(person.email)
  await page.locator('input[type=password]').fill(password)
  const terms = page.getByRole('checkbox')
  if (await terms.count()) await terms.first().check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
  return page
}

const shot = async (page, name, locator) => {
  if (!shots) return
  if (locator) await locator.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${shots}/${name}.png` })
}

async function fill(page, name) {
  await page.goto(`${preview}/skills/new`)
  await page.getByLabel('Skill name').fill(name)
  await page.getByLabel('Description', { exact: true }).fill('Practice skill.')
  await page.getByRole('button', { name: 'Write Instructions' }).click()
  await page
    .getByRole('textbox', { name: 'Skill Instructions', exact: true })
    .fill('Read the notes and list the action items.')
  await page.getByLabel('Category and tags').fill('writing')
  await page.getByRole('radio', { name: /^Public/ }).check()
}

for (const width of [375, 1440]) {
  test(`a deleted name gets a new address at ${width}px`, async (t) => {
    const owner = await newAccount(`own${width}`)
    const other = await newAccount(`oth${width}`)
    const page = await open(t, width, owner)
    const name = `Test one ${String(Date.now()).slice(-6)}`
    const slug = name.toLowerCase().replaceAll(' ', '-')
    const address = (p) => p.locator('[id$="-id"]').first()
    const owned = async (uid) =>
      (await db.collection('skills').where('owner_uid', '==', uid).get()).docs
        .map((d) => d.id)
        .sort()

    async function create(p) {
      await p
        .getByRole('button', { name: /^(Save|Publish|Submit)/ })
        .last()
        .click()
      const confirm = p.getByRole('dialog').getByRole('button', {
        name: /Publish|Share|Submit|Save|Continue/,
      })
      if (
        await confirm
          .first()
          .waitFor({ timeout: 2500 })
          .then(
            () => true,
            () => false,
          )
      )
        await confirm.first().click()
    }

    await fill(page, name)
    await create(page)
    await page.waitForURL(/edit=/)
    assert.deepEqual(await owned(owner.uid), [slug])

    await page.goto(`${preview}/me`)
    await shot(page, `${width}-1-my-items`)
    await page
      .getByRole('button', { name: new RegExp(`^Delete ${name}`) })
      .click()
    await page.getByText(name, { exact: true }).first().waitFor({
      state: 'detached',
    })
    assert.deepEqual(await owned(owner.uid), [])

    // The same person, the same name.
    await fill(page, name)
    await page.getByText(/has been used/).waitFor()
    assert.equal(await address(page).inputValue(), `${slug}-${owner.handle}`)
    await shot(page, `${width}-2-same-person`, address(page))
    await create(page)
    await page.waitForURL(/edit=/)
    assert.deepEqual(await owned(owner.uid), [`${slug}-${owner.handle}`])

    // Someone else, the same name.
    const second = await open(t, width, other)
    await fill(second, name)
    await second.getByText(/has been used/).waitFor()
    assert.equal(await address(second).inputValue(), `${slug}-${other.handle}`)
    await shot(second, `${width}-3-other-person`, address(second))
    // Typing the old address by hand is refused too.
    await address(second).fill(slug)
    await second.getByText(/has already been used/).waitFor()
    await create(second)
    await second.waitForTimeout(1500)
    assert.deepEqual(await owned(other.uid), [])
    await shot(second, `${width}-4-typed-old`, address(second))
  })
}

/** What the site and the rules compute for a used-up address. */
const retire = (kind, id) =>
  db
    .doc(
      `retired_addresses/${createHash('sha256').update(`${kind}:${id}`).digest('hex').toUpperCase()}`,
    )
    .set({})

for (const width of [375, 1440]) {
  test(`the agent and council address boxes do the same at ${width}px`, async (t) => {
    const owner = await newAccount(`ac${width}`)
    const page = await open(t, width, owner)
    const stamp = String(Date.now()).slice(-6)

    const agent = `test-agent-${stamp}`
    await retire('agent', agent)
    await page.goto(`${preview}/studio`)
    await page.getByLabel('Name', { exact: true }).fill(`Test agent ${stamp}`)
    await page
      .getByRole('navigation', { name: 'Studio steps' })
      .getByRole('button', { name: /Access|Publish|Share/ })
      .first()
      .click()
    await page.getByRole('radio', { name: /^Public/ }).check()
    await page.getByText(/has been used/).waitFor()
    const box = page.getByLabel('Public web address')
    assert.equal(await box.inputValue(), `${agent}-${owner.handle}`)
    await shot(page, `${width}-5-agent`, box)

    const council = `test-team-${stamp}`
    await retire('council', council)
    await db.doc(`councils/${council}-old1`).set({
      council_schema_version: 1,
      id: `${council}-old1`,
      version: '1.0.0',
      name: `Test team ${stamp}`,
      description: 'Practice council.',
      tags: ['writing'],
      instructions: 'Work together.',
      members: [1, 2].map((order) => ({
        ref: { kind: 'skill', id: `member-${order}`, version: '1.0.0' },
        role: `Role ${order}`,
        order,
      })),
      visibility: 'private',
      owner_uid: owner.uid,
      review_status: 'pending',
      author: {
        uid: owner.uid,
        name: 'Practice Person',
        handle: owner.handle,
        verified: false,
      },
      stats: { updated_at: new Date().toISOString() },
    })
    await page.goto(`${preview}/councils/${council}-old1?mine=1`)
    await page.getByLabel('Change visibility').selectOption('friends')
    await page.getByText(/has been used/).waitFor()
    const councilBox = page.locator('#council-address')
    assert.equal(await councilBox.inputValue(), `${council}-${owner.handle}`)
    await shot(page, `${width}-6-council`, councilBox)
  })
}
