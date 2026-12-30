// Google sign-in in practice mode: redirect on phones, popup on desktop with a
// redirect fallback, the slow-popup offer, the in-app browser notice, and
// /connect keeping its ticket across a redirect. Needs the Auth emulator and a
// Vite emulator preview on ports 9099 and 4173 (docs/LOCAL_TESTING.md).
// Firebase loads a helper from apis.google.com even in practice mode, so the
// machine running this needs to reach that host.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const { chromium, devices } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const BASE = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'
const browser = await chromium.launch()
test.after(() => browser.close())

async function pickGoogle(page, email) {
  // The Auth emulator's stand-in for Google's account picker.
  const existing = page.getByText(email, { exact: true })
  const create = page.getByText('Add new account')
  await existing.or(create).first().waitFor({ timeout: 15_000 })
  if (await existing.isVisible()) return existing.click()
  await create.click()
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByRole('button', { name: 'Sign in with Google.com' }).click()
}

async function openDialog(page) {
  await page.goto(BASE + '/')
  const menu = page.getByRole('button', { name: 'Menu', exact: true })
  if (await menu.isVisible()) await menu.click()
  await page
    .getByRole('button', { name: 'Sign in', exact: true })
    .filter({ visible: true })
    .first()
    .click()
  const dialog = page.getByRole('dialog', { name: /Sign in/ })
  const google = dialog.getByRole('button', { name: 'Continue with Google' })
  await google.waitFor()
  await dialog.getByRole('checkbox', { name: /13 or older/ }).check()
  await page.waitForFunction(
    () =>
      !document
        .querySelector('[role=dialog] button[disabled]')
        ?.textContent?.includes('Google'),
  )
  return { dialog, google }
}

const run = (name, fn) => test(name, { timeout: 60_000 }, fn)

const account = (tag) => `${tag}-${Date.now()}@example.test`

for (const device of ['iPhone 13', 'Pixel 7']) {
  run(`${device}: site Google uses the redirect and signs in`, async () => {
    const context = await browser.newContext(devices[device])
    const page = await context.newPage()
    let popups = 0
    page.on('popup', () => popups++)
    const { google } = await openDialog(page)
    await google.click()
    await page.waitForURL(/127\.0\.0\.1:9099\/emulator\/auth\/handler/, {
      timeout: 15_000,
    })
    await pickGoogle(page, account('phone'))
    // A first Google sign-in opens the welcome step.
    await page
      .getByRole('dialog', { name: /^Welcome/ })
      .or(page.getByRole('button', { name: /^Account:/ }))
      .first()
      .waitFor({ timeout: 15_000 })
    assert.equal(popups, 0, 'no popup on a phone')
    await context.close()
  })

  run(`${device}: /connect Google redirect keeps the ticket`, async () => {
    const context = await browser.newContext(devices[device])
    const page = await context.newPage()
    const tickets = []
    await page.route('**/connect/describe', (route) => {
      tickets.push(route.request().postDataJSON().r)
      return route.fulfill({
        json: {
          host: 'chatgpt.com',
          name: 'ChatGPT',
          loopback: false,
          scopes: ['items:read', 'items:write'],
        },
      })
    })
    await page.goto(BASE + '/connect#r=practice-ticket')
    await page.getByText('chatgpt.com', { exact: true }).waitFor()
    // Untick save so we can check the choice survives the round trip.
    await page.getByLabel(/save private items/).uncheck()
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('checkbox', { name: /13 or older/ }).check()
    await dialog.getByRole('button', { name: 'Continue with Google' }).click()
    await page.waitForURL(/9099\/emulator\/auth\/handler/, { timeout: 15_000 })
    await pickGoogle(page, account('connect'))
    await page
      .getByRole('button', { name: 'Allow', exact: true })
      .waitFor({ timeout: 15_000 })
    assert.deepEqual(tickets, ['practice-ticket', 'practice-ticket'])
    assert.equal(await page.getByLabel(/save private items/).isChecked(), false)
    assert.match(await page.locator('main').innerText(), /Signed in as/)
    assert.equal(
      await page.evaluate(() =>
        sessionStorage.getItem('agentlemon.connect.redirect'),
      ),
      null,
    )
    await context.close()
  })
}

run('Desktop: popup still works', async () => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  })
  const page = await context.newPage()
  const { google } = await openDialog(page)
  const popupPromise = page.waitForEvent('popup')
  await google.click()
  const popup = await popupPromise
  await pickGoogle(popup, account('desktop'))
  await page
    .getByRole('button', { name: /^Account:/ })
    .waitFor({ timeout: 15_000 })
  assert.equal(page.url().startsWith(BASE), true)
  await context.close()
})

run('Desktop: blocked popup falls back to the redirect', async () => {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  })
  await context.addInitScript(() => {
    window.open = () => null
  })
  const page = await context.newPage()
  const { google } = await openDialog(page)
  await google.click()
  await page.waitForURL(/9099\/emulator\/auth\/handler/, { timeout: 15_000 })
  await pickGoogle(page, account('blocked'))
  await page
    .getByRole('button', { name: /^Account:/ })
    .waitFor({ timeout: 15_000 })
  await context.close()
})

run(
  'Desktop: a stalled Google window stops spinning by 15 s and offers this tab',
  async () => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    })
    // The Google window opens but never answers.
    await context.route('**/emulator/auth/handler*', () => {})
    const page = await context.newPage()
    const { dialog, google } = await openDialog(page)
    await google.click()
    const began = Date.now()
    const status = dialog.getByRole('status')
    await status.waitFor({ timeout: 16_000 })
    const waited = Date.now() - began
    assert.ok(waited <= 15_500, `waited ${waited} ms`)
    assert.match(await status.innerText(), /Still waiting for Google/)
    assert.equal(
      await dialog.locator('.animate-spin').count(),
      0,
      'spinner stopped',
    )
    await context.unroute('**/emulator/auth/handler*')
    await status.getByRole('button', { name: 'continue in this tab' }).click()
    await page.waitForURL(/9099\/emulator\/auth\/handler/, { timeout: 15_000 })
    await pickGoogle(page, account('slow'))
    await page
      .getByRole('button', { name: /^Account:/ })
      .waitFor({ timeout: 15_000 })
    await context.close()
  },
)

run('Instagram in-app browser shows the open-in-Safari notice', async () => {
  const context = await browser.newContext({
    ...devices['iPhone 13'],
    userAgent:
      devices['iPhone 13'].userAgent.replace(/ Safari\/[\d.]+/, '') +
      ' Instagram 400.0.0.0.0',
  })
  const page = await context.newPage()
  const { dialog } = await openDialog(page)
  const note = dialog.getByRole('note')
  await note.waitFor()
  assert.match(await note.innerText(), /Instagram's browser/)
  assert.match(await note.innerText(), /Safari or Chrome/)
  await context.close()
})

run(
  'Returning from Google with an error reopens the dialog with a message',
  async () => {
    const context = await browser.newContext(devices['iPhone 13'])
    const page = await context.newPage()
    await page.goto(BASE + '/')
    // Pretend a redirect started, then fail the redirect lookup.
    await page.evaluate(() => {
      sessionStorage.setItem('agentlemon.auth.redirect', String(Date.now()))
      localStorage.setItem('agentlemon:signed-in', '1')
    })
    await context.route('**/accounts:lookup*', (route) => route.abort())
    await context.route('**/emulator/auth/handler*', (route) => route.abort())
    await page.reload()
    // Either signed out quietly (no pending redirect in Firebase) or the dialog
    // with a message; never a spinner that never ends.
    const signedOut = page.getByRole('button', { name: 'Menu', exact: true })
    await signedOut
      .or(page.getByRole('dialog'))
      .first()
      .waitFor({ timeout: 15_000 })
    await page.waitForTimeout(13_000)
    assert.equal(await page.locator('[role=dialog] .animate-spin').count(), 0)
    assert.equal(
      await page.evaluate(() =>
        sessionStorage.getItem('agentlemon.auth.redirect'),
      ),
      null,
    )
    await context.close()
  },
)
