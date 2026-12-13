// Run against the emulator preview with Auth and Firestore emulators running.
// Pins a public skill from its page, makes the pin look one version old, and
// checks the bell: badge, Copy prompt, Keep. Shots go to AGENTLEMON_SHOTS.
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
const T = '2026-12-12T00:00:00.000Z'
const skillId = 'binomial-option-pricing'

for (const width of [1440, 375]) {
  test(`Pin a skill and see its update in the bell at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const handle = `bell-${width}-${String(Date.now()).slice(-6)}`
    const { uid } = await accounts.createUser({
      email: `${handle}@example.com`,
      password,
      emailVerified: true,
    })
    await db.doc(`users/${uid}`).set({
      handle,
      display_name: 'Bell Person',
      avatar_url: null,
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`handles/${handle}`).set({ uid })
    await db.doc(`users/${uid}/private/stacks`).set({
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
      placements: {},
      updated_at: T,
    })
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))

    await page.goto(`${preview}/skills/new`)
    await page.locator('input[type=email]').fill(`${handle}@example.com`)
    await page.locator('input[type=password]').fill(password)
    await page.locator('button[type=submit]').click()
    await page.locator('input[type=email]').waitFor({ state: 'detached' })

    // Nothing pinned: the bell is quiet.
    await page.goto(`${preview}/skills/${skillId}`)
    const bell = page.getByRole('button', { name: /^Updates/ })
    await bell.waitFor()
    assert.equal(await bell.getAttribute('aria-label'), 'Updates, nothing new')

    // Pin from the skill page.
    await page.getByRole('button', { name: 'Add to stack' }).first().click()
    await page.getByRole('button', { name: /Claude/ }).click()
    await page.getByText(/Pinned at v/).waitFor()
    const pins = (await db.doc(`users/${uid}/private/stack_pins`).get()).data()
    const pin = pins.pins[`skill:${skillId}`]
    assert.deepEqual(pin.stacks, ['claude'])
    assert.ok(pin.version && pin.author && pin.name)

    // The pin shows on the board and on its stack's settings page.
    await page.goto(`${preview}/stacks?view=board`)
    await page.getByRole('heading', { name: 'Pinned from others' }).waitFor()
    await page.getByRole('link', { name: pin.name }).waitFor()
    if (shots)
      await page.screenshot({
        path: `${shots}/pinned-board-${width}.png`,
        fullPage: true,
      })
    if (width >= 768) {
      // The map is the default view: a button there leads to the pins.
      await page.goto(`${preview}/stacks`)
      await page
        .getByRole('button', { name: 'Pinned from others (1)' })
        .waitFor()
      if (shots)
        await page.screenshot({ path: `${shots}/pinned-map-${width}.png` })
      await page.getByRole('button', { name: 'Pinned from others (1)' }).click()
      await page.getByRole('heading', { name: 'Pinned from others' }).waitFor()
    }
    await page.goto(`${preview}/stacks/claude`)
    await page.getByRole('heading', { name: 'Pinned from others' }).waitFor()
    // The brief preview matches what the connector sends.
    await page.getByText(`skill ${skillId}@${pin.version}`).waitFor()
    if (shots)
      await page.screenshot({
        path: `${shots}/pinned-settings-${width}.png`,
        fullPage: true,
      })

    // Make the pin one version old, as if the author had just published.
    await db.doc(`users/${uid}/private/stack_pins`).update({
      [`pins.skill:${skillId}.version`]: '0.9.0',
    })
    await page.reload()
    await page.getByRole('button', { name: 'Updates, 1 new' }).click()
    const panel = page.getByRole('dialog', { name: 'Updates' })
    await panel.getByText(`v0.9.0 → v${pin.version}`).waitFor()
    // Flush right: the panel ends where the account picture ends.
    if (width >= 768) {
      const box = await panel.boundingBox()
      const avatar = await page
        .locator('header button[aria-haspopup="dialog"]')
        .last()
        .boundingBox()
      assert.ok(
        Math.abs(box.x + box.width - (avatar.x + avatar.width)) <= 2,
        'panel right edge matches the account picture',
      )
    }
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    )
    if (shots)
      await page.screenshot({ path: `${shots}/bell-open-${width}.png` })
    if (shots && width < 768) {
      await page.getByRole('button', { name: 'Close updates' }).click()
      await page.screenshot({ path: `${shots}/menu-icon-${width}.png` })
      await page.getByRole('button', { name: /^Account:/ }).click()
      await page.getByRole('dialog', { name: 'Account' }).waitFor()
      await page.waitForTimeout(500)
      await page.screenshot({ path: `${shots}/menu-open-${width}.png` })
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Updates, 1 new' }).click()
    }

    if (width < 768) {
      // A phone shows a menu icon, not the picture, and the panel can be left.
      const menu = page.locator('header button[aria-haspopup="dialog"]').last()
      assert.equal(await menu.locator('svg').isVisible(), true)
      assert.equal(await menu.locator('img').count(), 0)
      await panel.getByRole('button', { name: 'Close updates' }).click()
      await panel.waitFor({ state: 'detached' })
      await page.getByRole('button', { name: 'Updates, 1 new' }).click()
      await panel.waitFor()
      // A full-screen page on a phone, not a sheet.
      const full = await panel.boundingBox()
      assert.ok(full.x === 0 && full.y === 0 && full.width === 375)
      assert.ok(full.height >= 899)
      await page.keyboard.press('Escape')
      await panel.waitFor({ state: 'detached' })
      await page.getByRole('button', { name: 'Updates, 1 new' }).click()
      await panel.waitFor()
    } else {
      assert.equal(
        await panel.getByRole('button', { name: 'Close updates' }).isVisible(),
        false,
      )
    }

    await panel.getByRole('button', { name: 'Copy prompt' }).click()
    await panel.getByRole('button', { name: 'Copied' }).waitFor()
    const text = await page.evaluate(() => navigator.clipboard.readText())
    assert.match(
      text,
      new RegExp(`version 0\\.9\\.0 with version ${pin.version}`),
    )

    await panel.getByRole('button', { name: 'Keep v0.9.0' }).click()
    await panel.getByText(/Nothing new/).waitFor()
    const kept = (await db.doc(`users/${uid}/private/stack_pins`).get()).data()
    assert.equal(kept.pins[`skill:${skillId}`].dismissed_version, pin.version)
    // Remove it from the stack's settings page.
    await page.goto(`${preview}/stacks/claude`)
    await page.getByRole('button', { name: /^Remove / }).click()
    await page
      .getByRole('heading', { name: 'Pinned from others' })
      .waitFor({ state: 'detached' })
    const gone = (await db.doc(`users/${uid}/private/stack_pins`).get()).data()
    assert.equal(gone.pins[`skill:${skillId}`], undefined)
    assert.deepEqual(errors, [])
  })
}
