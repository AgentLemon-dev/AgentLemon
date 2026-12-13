// Run against the emulator preview with Auth and Firestore emulators running.
// Pins a public skill, turns a stack public, and checks a visitor sees it on
// the owner's profile. Shots go to AGENTLEMON_SHOTS.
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
  return { uid, handle, email: `${handle}@example.com` }
}

async function signIn(page, email) {
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
}

for (const width of [1440, 375]) {
  test(`Share a stack on the profile at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-6)
    const owner = await person(`sharer-${width}-${stamp}`, 'Sharer Person')
    const visitor = await person(`visitor-${width}-${stamp}`, 'Visitor Person')
    await db.doc(`users/${owner.uid}/private/stacks`).set({
      stacks_schema_version: 1,
      stacks: [
        {
          id: 'claude',
          name: 'Claude',
          app: 'claude',
          color: 'orange',
          capabilities: ['browse'],
        },
      ],
      rules: [{ id: 'r1', when: { saved_from: 'claude' }, to: 'claude' }],
      placements: {
        'skill:my-private-draft': {
          stacks: ['claude'],
          placed_by: 'user',
          updated_at: '2026-12-12T00:00:00.000Z',
        },
      },
      updated_at: '2026-12-12T00:00:00.000Z',
    })
    // The visitor already has stacks set up, as copying needs.
    await db.doc(`users/${visitor.uid}/private/stacks`).set({
      stacks_schema_version: 1,
      stacks: [
        {
          id: 'chatgpt',
          name: 'ChatGPT',
          app: 'chatgpt',
          color: 'teal',
          capabilities: ['browse'],
        },
      ],
      rules: [{ id: 'r1', when: { saved_from: 'chatgpt' }, to: 'chatgpt' }],
      placements: {},
      updated_at: '2026-12-12T00:00:00.000Z',
    })
    const errors = []
    const mine = await browser.newPage({ viewport: { width, height: 900 } })
    mine.setDefaultTimeout(12000)
    mine.on('pageerror', (error) => errors.push(error.message))
    await signIn(mine, owner.email)

    await mine.goto(`${preview}/skills/${skillId}`)
    await mine.getByRole('button', { name: 'Add to stack' }).first().click()
    await mine.getByRole('button', { name: /Claude/ }).click()
    await mine.getByText(/Pinned at v/).waitFor()

    // A stack with a private item cannot go public: a dialog explains why.
    await mine.goto(`${preview}/stacks?layout=board`)
    await mine.getByRole('button', { name: 'Your AIs' }).click()
    const cardSwitch = mine.getByRole('switch', {
      name: 'Show Claude on your profile',
    })
    await cardSwitch.waitFor()
    await mine.waitForFunction(
      () => !document.querySelector('[role=switch]')?.hasAttribute('disabled'),
    )
    await cardSwitch.click()
    const dialog = mine.getByRole('dialog')
    await dialog
      .getByRole('heading', {
        name: 'This stack has items that are not public',
      })
      .waitFor()
    await dialog.getByText('my-private-draft').waitFor()
    if (shots) await mine.screenshot({ path: `${shots}/popup-${width}.png` })
    assert.equal(
      (await db.doc(`profile_stacks/${owner.uid}`).get()).exists,
      false,
    )
    await dialog.getByRole('button', { name: 'Keep it private' }).click()
    if (shots)
      await mine.screenshot({
        path: `${shots}/board-switch-${width}.png`,
        fullPage: true,
      })
    // The private item gets published (reviewed and approved): now it can go.
    await db.doc(`users/${owner.uid}/private/stacks`).update({
      placements: {},
    })

    // Private by default: no public copy yet.
    await mine.goto(`${preview}/stacks/claude`)
    const toggle = mine.getByRole('switch', {
      name: 'Show Claude on your profile',
    })
    await toggle.waitFor()
    await mine.getByText('Only you can see this stack.').waitFor()
    assert.equal(
      (await db.doc(`profile_stacks/${owner.uid}`).get()).exists,
      false,
    )
    if (shots)
      await mine.screenshot({ path: `${shots}/toggle-off-${width}.png` })

    await mine.waitForFunction(
      () => !document.querySelector('[role=switch]')?.hasAttribute('disabled'),
    )
    await toggle.click()
    await mine.getByText(/Anyone signed in can see this stack/).waitFor()
    const published = (await db.doc(`profile_stacks/${owner.uid}`).get()).data()
    assert.deepEqual(published.stacks[0].items, [`skill:${skillId}`])
    assert.equal(published.stacks[0].name, 'Claude')
    await mine.waitForTimeout(500)
    if (shots)
      await mine.screenshot({ path: `${shots}/toggle-on-${width}.png` })

    // A visitor sees it on the profile.
    const other = await browser.newPage({ viewport: { width, height: 900 } })
    other.setDefaultTimeout(12000)
    other.on('pageerror', (error) => errors.push(error.message))
    await signIn(other, visitor.email)
    await other.goto(`${preview}/u/${owner.handle}`)
    await other.getByRole('tab', { name: /Stacks/ }).click()
    await other.getByRole('heading', { name: 'Claude' }).waitFor()
    await other.getByText(skillId).first().waitFor()
    assert.equal(
      await other.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    )
    if (shots)
      await other.screenshot({ path: `${shots}/profile-stacks-${width}.png` })

    // The visitor copies it into their own stacks.
    await other.getByRole('button', { name: 'Copy to my stacks' }).click()
    await other
      .getByText(/Copied as "Claude \(copy\)" with 1 pinned item/)
      .waitFor()
    if (shots) await other.screenshot({ path: `${shots}/copied-${width}.png` })
    const copied = (
      await db.doc(`users/${visitor.uid}/private/stacks`).get()
    ).data()
    const made = copied.stacks.find((entry) => entry.name === 'Claude (copy)')
    assert.ok(made, 'a new stack exists')
    const copiedPins = (
      await db.doc(`users/${visitor.uid}/private/stack_pins`).get()
    ).data()
    assert.deepEqual(copiedPins.pins[`skill:${skillId}`].stacks, [made.id])
    // Editing a pinned item turns it into the visitor's own private copy.
    await other.goto(`${preview}/stacks/${made.id}`)
    await other.getByRole('button', { name: 'Make my own copy' }).waitFor()
    if (shots)
      await other.screenshot({ path: `${shots}/copied-settings-${width}.png` })
    await other.getByRole('button', { name: 'Make my own copy' }).click()
    await other
      .getByRole('heading', { name: 'Pinned from others' })
      .waitFor({ state: 'detached' })
    const own = (
      await db.doc(`users/${visitor.uid}/private/stacks`).get()
    ).data()
    assert.equal(
      Object.keys(own.placements).filter((key) => key.startsWith('skill:'))
        .length,
      1,
    )

    // A private item added to a public stack switches it back to private.
    await db.doc(`users/${owner.uid}/private/stacks`).update({
      placements: {
        'skill:my-private-draft': {
          stacks: ['claude'],
          placed_by: 'user',
          updated_at: '2026-12-12T00:00:00.000Z',
        },
      },
    })
    await mine.goto(`${preview}/stacks?layout=board`)
    await mine.getByRole('button', { name: 'Your AIs' }).click()
    await mine.getByText(/went back to private/).waitFor()
    const after = (await db.doc(`profile_stacks/${owner.uid}`).get()).data()
    assert.equal(after.stacks.length, 0)
    if (shots)
      await mine.screenshot({ path: `${shots}/auto-private-${width}.png` })
    assert.deepEqual(errors, [])
  })
}
