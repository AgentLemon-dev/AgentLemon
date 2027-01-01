// Run with the emulator preview and local Auth and Firestore emulators.
// Set AGENTLEMON_SHOTS to save the member and admin layout screenshots.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'
const shots = process.env.AGENTLEMON_SHOTS
const password = 'a-practice-password'
const widths = [1440, 1280, 1024, 768, 375]
const themes = { light: 't1', dark: 't5' }
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
})
test.after(() => browser.close())

async function open(t, width = 1024) {
  const context = await browser.newContext({ viewport: viewport(width) })
  t.after(() => context.close())
  const page = await context.newPage()
  await page.addInitScript(() =>
    localStorage.setItem('agentlemon.firstVisit.seen', '1'),
  )
  return page
}

function viewport(width) {
  return { width, height: width < 768 ? 812 : 900 }
}

function emulator() {
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^127\.0\.0\.1:\d+$/)
  assert.match(new URL(preview).hostname, /^(127\.0\.0\.1|localhost)$/)
  const app = initializeApp({ projectId: 'demo-agentlemon' }, randomUUID())
  return getAuth(app)
}

async function seedDocument(path, fields) {
  const firestore = process.env.FIRESTORE_EMULATOR_HOST
  assert.match(firestore ?? '', /^127\.0\.0\.1:\d+$/)
  const url = `http://${firestore}/v1/projects/demo-agentlemon/databases/(default)/documents/${path}`
  const headers = {
    Authorization: 'Bearer owner',
    'Content-Type': 'application/json',
  }
  const response = await fetch(url, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ fields }),
    signal: AbortSignal.timeout(20_000),
  })
  assert.ok(
    response.ok,
    `Could not seed the Firestore emulator (HTTP ${response.status})`,
  )
  return () =>
    fetch(url, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(10_000),
    })
}

async function createAccount({
  role = 'member',
  emailVerified = true,
  domain = 'example.test',
} = {}) {
  const accounts = emulator()
  const email = `navigation-${randomUUID()}@${domain}`
  const displayName = role === 'admin' ? 'Practice Admin' : 'Practice Member'
  const { uid } = await accounts.createUser({
    email,
    password,
    emailVerified,
    displayName,
  })
  if (role === 'admin')
    await seedDocument(`admins/${uid}`, { role: { stringValue: role } })
  return { email, uid, accounts }
}

const header = (page) => page.locator('[data-site-header]')
const avatar = (page) => header(page).getByRole('link', { name: /^Profile:/ })
const admin = (page) =>
  header(page).getByRole('button', { name: 'Admin', exact: true })
const signOut = (page) =>
  header(page).getByRole('button', { name: 'Sign out', exact: true }).first()
const mainNav = (page) =>
  page.getByRole('navigation', { name: 'Main', exact: true })
const moreButton = (page) =>
  mainNav(page).getByRole('button', { name: 'More', exact: true })

async function signIn(page, { email, uid }) {
  await page.goto(preview + '/about')
  await header(page)
    .getByRole('button', { name: 'Sign in', exact: true })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Sign in to AgentLemon' })
  await dialog.getByRole('checkbox').check()
  await dialog.getByLabel('Email', { exact: true }).fill(email)
  await dialog.getByLabel('Password', { exact: true }).fill(password)
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await avatar(page).waitFor()
  // Let the app finish saving the tick before any screenshot reloads the page.
  await page.waitForFunction(
    (id) => localStorage.getItem(`agentlemon.terms-ok.${id}`),
    uid,
  )
}

const focused = (locator) =>
  locator.evaluate((element) => element === document.activeElement)

async function tabTo(page, locator) {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await focused(locator)) return
    await page.keyboard.press('Tab')
  }
  assert.fail('Could not reach the control with Tab')
}

async function takeShot(page, name) {
  if (!shots) return
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({
    path: join(shots, `${name}.png`),
    animations: 'disabled',
  })
}

async function applyTheme(page, id) {
  await page.evaluate(
    (theme) => localStorage.setItem('agentlemon.theme', theme),
    id,
  )
  await page.reload()
  await avatar(page).waitFor()
  await page.waitForFunction(
    (theme) => document.documentElement.dataset.theme === theme,
    id,
  )
}

async function assertHeaderFits(page, width) {
  await page.evaluate(() => document.fonts.ready)
  const problems = await header(page).evaluate((element) => {
    const visible = Array.from(element.querySelectorAll('a, button, input'))
      .filter((control) => control.getClientRects().length)
      .map((control) => ({
        label:
          control.getAttribute('aria-label') ||
          control.textContent?.trim() ||
          'Search',
        rect: control.getBoundingClientRect(),
      }))
      .sort((a, b) => a.rect.left - b.rect.left)
    const problems = []
    if (document.documentElement.scrollWidth > innerWidth)
      problems.push('page scrolls sideways')
    visible.forEach(({ label, rect }, index) => {
      if (rect.left < 0 || rect.right > innerWidth)
        problems.push(`${label} runs offscreen`)
      if (index && visible[index - 1].rect.right > rect.left + 1)
        problems.push(`${visible[index - 1].label} overlaps ${label}`)
      if (
        Math.abs(
          rect.top +
            rect.height / 2 -
            (visible[0].rect.top + visible[0].rect.height / 2),
        ) > 1
      )
        problems.push(`${label} is outside the header row`)
    })
    return problems
  })
  assert.deepEqual(problems, [], `Header should fit at ${width}px`)
  if (width >= 1100)
    assert.ok(
      await header(page).getByText('AgentLemon', { exact: true }).isVisible(),
    )
}

test('the not-found page links directly to the agent catalog', async (t) => {
  const page = await open(t)
  await page.goto(preview + '/missing-practice-route')
  await page.getByRole('link', { name: 'Browse agents' }).click()
  await page
    .getByRole('heading', { name: 'Explore agents', level: 1, exact: true })
    .waitFor()
  assert.equal(new URL(page.url()).pathname, '/agents')
})

test('signed-out visitors have no account links on desktop or in More', async (t) => {
  const page = await open(t, 768)
  await page.goto(preview + '/about')
  await header(page)
    .getByRole('button', { name: 'Sign in', exact: true })
    .waitFor()
  assert.equal(
    await mainNav(page).getByRole('link', { name: 'Stacks' }).count(),
    0,
  )
  assert.equal(await avatar(page).count(), 0)
  assert.equal(await admin(page).count(), 0)
  assert.equal(await signOut(page).count(), 0)
  await assertHeaderFits(page, 768)

  await page.setViewportSize(viewport(375))
  await moreButton(page).click()
  const menu = page.getByRole('dialog', { name: 'Menu', exact: true })
  await menu.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
  assert.equal(await menu.getByRole('link', { name: 'Stacks' }).count(), 0)
})

test('a member can open their profile and cancel or confirm sign-out using just the keyboard', async (t) => {
  const page = await open(t)
  await signIn(page, await createAccount())
  assert.equal(await admin(page).count(), 0)
  const stacks = mainNav(page).getByRole('link', {
    name: 'Stacks',
    exact: true,
  })
  await tabTo(page, stacks)
  await page.keyboard.press('Enter')
  await page.waitForURL('**/stacks')
  assert.equal(await stacks.getAttribute('aria-current'), 'page')

  await tabTo(page, avatar(page))
  await page.keyboard.press('Enter')
  await page.waitForURL('**/me')
  const heading = page.getByRole('heading', {
    level: 1,
    name: 'Practice Member',
  })
  await heading.waitFor()
  assert.equal(await focused(heading), true)
  assert.equal(
    await page.getByRole('dialog', { name: 'Account', exact: true }).count(),
    0,
  )

  const trigger = signOut(page)
  const confirmation = page.getByRole('dialog', {
    name: 'Sign out?',
    exact: true,
  })
  const cancel = confirmation.getByRole('button', {
    name: 'Cancel',
    exact: true,
  })
  const confirm = confirmation.getByRole('button', {
    name: 'Sign out',
    exact: true,
  })
  await tabTo(page, trigger)
  await trigger.getByText('Sign out', { exact: true }).waitFor()
  await page.keyboard.press('Enter')
  await cancel.waitFor()
  assert.equal(await focused(cancel), true)
  await takeShot(page, 'sign-out-confirmation')
  await page.keyboard.press('Enter')
  await confirmation.waitFor({ state: 'hidden' })
  assert.equal(await focused(trigger), true)
  await avatar(page).waitFor()

  await page.keyboard.press('Enter')
  await confirmation.waitFor()
  await page.keyboard.press('Escape')
  await confirmation.waitFor({ state: 'hidden' })
  assert.equal(await focused(trigger), true)

  await page.keyboard.press('Enter')
  await confirmation.waitFor()
  await heading.click()
  await confirmation.waitFor({ state: 'hidden' })
  await avatar(page).waitFor()

  // Sign out on a public page so the desktop Sign in button is the focus target.
  await page.goto(preview + '/about')
  await trigger.waitFor()
  await tabTo(page, trigger)
  await page.keyboard.press('Enter')
  await cancel.waitFor()
  await page.keyboard.press('Tab')
  assert.equal(await focused(confirm), true)
  await page.keyboard.press('Enter')
  const signInButton = header(page).getByRole('button', {
    name: 'Sign in',
    exact: true,
  })
  await signInButton.waitFor()
  assert.equal(await focused(signInButton), true)
  assert.equal(
    await mainNav(page).getByRole('link', { name: 'Stacks' }).count(),
    0,
  )
})

test('Admin opens only the allowed management pages, with the report badge', async (t) => {
  const page = await open(t, 768)
  const account = await createAccount({ role: 'admin' })
  t.after(
    await seedDocument(`bug_reports/${randomUUID()}`, {
      status: { stringValue: 'new' },
    }),
  )
  await signIn(page, account)
  const trigger = admin(page)
  await trigger.waitFor()
  await tabTo(page, trigger)
  await page.keyboard.press('Enter')
  const panel = page.getByRole('dialog', { name: 'Admin', exact: true })
  const close = panel.getByRole('button', { name: 'Close', exact: true })
  await close.waitFor()
  assert.equal(await focused(close), true)
  await panel.getByRole('link', { name: /^Bug reports [1-9]\d*$/ }).waitFor()
  await panel
    .getByRole('link', { name: 'Content reports', exact: true })
    .waitFor()
  assert.equal(await panel.getByRole('link').count(), 3)
  await takeShot(page, 'admin-sidebar')
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await focused(trigger), true)

  await page.keyboard.press('Enter')
  await close.waitFor()
  await page.keyboard.press('Tab')
  assert.equal(
    await focused(panel.getByRole('link', { name: 'Review queue' })),
    true,
  )
  await page.keyboard.press('Enter')
  await page.waitForURL('**/review')
  await panel.waitFor({ state: 'hidden' })
  await trigger.waitFor()
})

test('Stacks still shows the company restriction when a member opens it', async (t) => {
  const domain = `company-${randomUUID()}.test`
  const account = await createAccount({ domain })
  t.after(
    await seedDocument(`enterprise_orgs/${domain}/settings/member_rules`, {
      off: { arrayValue: { values: [{ stringValue: 'stacks' }] } },
    }),
  )
  const page = await open(t)
  await signIn(page, account)
  const stacks = mainNav(page).getByRole('link', {
    name: 'Stacks',
    exact: true,
  })
  await stacks.click()
  await page.waitForURL('**/stacks')
  await page
    .getByText(
      'Your company has this turned off. Please contact your administrator.',
    )
    .waitFor()
  assert.equal(await stacks.getAttribute('aria-current'), 'page')
})

test('email verification is one profile click away and still works in the phone menu', async (t) => {
  const page = await open(t, 768)
  const account = await createAccount({ emailVerified: false })
  await signIn(page, account)
  const profile = header(page).getByRole('link', { name: /email not verified/ })
  await tabTo(page, profile)
  await page.keyboard.press('Enter')
  await page.waitForURL('**/me')
  const reminder = page.getByRole('region', { name: 'Verify your email' })
  await reminder.waitFor()
  await takeShot(page, 'email-reminder')
  const check = reminder.getByRole('button', { name: 'I have confirmed it' })
  const resend = reminder.getByRole('button', { name: 'Send the email again' })
  await tabTo(page, check)
  await page.keyboard.press('Enter')
  await reminder.getByText(/Not confirmed yet/).waitFor()
  await tabTo(page, resend)
  await page.keyboard.press('Enter')
  await reminder.getByText(/Sent\. Check your inbox/).waitFor()

  await page.setViewportSize(viewport(375))
  await moreButton(page).click()
  const panel = page.getByRole('dialog', { name: 'Account', exact: true })
  await panel.getByRole('region', { name: 'Verify your email' }).waitFor()
  await panel.getByRole('button', { name: 'Sign out', exact: true }).waitFor()
  assert.equal(
    await panel.getByRole('link', { name: 'Stacks', exact: true }).count(),
    1,
  )
  assert.equal(
    await mainNav(page)
      .getByRole('link', { name: 'Stacks', exact: true })
      .count(),
    1,
  )
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert.equal(await focused(moreButton(page)), true)

  await page.setViewportSize(viewport(768))
  await account.accounts.updateUser(account.uid, { emailVerified: true })
  await check.click()
  await reminder.waitFor({ state: 'hidden' })
  assert.doesNotMatch(
    await avatar(page).getAttribute('aria-label'),
    /email not verified/,
  )
})

for (const role of ['member', 'admin']) {
  test(
    `the ${role} header fits on desktop and has the complete phone More menu`,
    { timeout: 120_000 },
    async (t) => {
      const page = await open(t, 1440)
      await signIn(page, await createAccount({ role }))
      for (const [mode, theme] of Object.entries(themes)) {
        await page.setViewportSize(viewport(1440))
        await applyTheme(page, theme)
        if (role === 'admin') await admin(page).waitFor()

        for (const width of widths) {
          await page.setViewportSize(viewport(width))
          await assertHeaderFits(page, width)
          if (width < 768) {
            assert.equal(await admin(page).count(), 0)
            assert.equal(
              await mainNav(page)
                .getByRole('link', { name: 'Stacks', exact: true })
                .count(),
              1,
            )
            await moreButton(page).click()
            const panel = page.getByRole('dialog', {
              name: 'Account',
              exact: true,
            })
            await panel
              .getByRole('button', { name: 'Sign out', exact: true })
              .waitFor()
            assert.equal(
              await panel
                .getByRole('link', { name: 'Stacks', exact: true })
                .count(),
              1,
            )
            if (role === 'admin')
              await panel.getByRole('link', { name: 'Review queue' }).waitFor()
            else
              assert.equal(
                await panel.getByRole('link', { name: 'Review queue' }).count(),
                0,
              )
            await takeShot(page, `${role}-${mode}-${width}`)
            await page.keyboard.press('Escape')
            await panel.waitFor({ state: 'hidden' })
          } else {
            assert.equal(
              await mainNav(page)
                .getByRole('link', { name: 'Stacks', exact: true })
                .count(),
              1,
            )
            await takeShot(page, `${role}-${mode}-${width}`)
          }
        }
      }
      if (role === 'admin') {
        await page.setViewportSize(viewport(768))
        for (const theme of ['t2', 't3', 't4', 't6', 't7a', 't7b']) {
          await applyTheme(page, theme)
          await admin(page).waitFor()
          for (const width of [768, 1024, 1100]) {
            await page.setViewportSize(viewport(width))
            await assertHeaderFits(page, width)
          }
        }
      }
    },
  )
}

test('footer has five controls in order with upward keyboard-accessible menus', async (t) => {
  const page = await open(t, 1440)
  await page.goto(preview + '/about')
  const footer = page.locator('footer')
  await footer.scrollIntoViewIfNeeded()

  const order = await footer.evaluate((el) =>
    Array.from(
      el.querySelectorAll(
        ':scope > div > a, :scope > div > button, :scope > div > div > button',
      ),
    ).map((node) => node.textContent?.replace(/\s+/g, ' ').trim()),
  )
  assert.deepEqual(order, [
    'About AgentLemon',
    'Terms and privacy',
    'Cookie choices',
    'Report content or a bug',
    'Source on GitHub',
  ])

  // Links inside both menus exist in the DOM before opening.
  for (const href of ['/terms', '/privacy', '/report-content', '/report-bug']) {
    assert.equal(await footer.locator(`a[href="${href}"]`).count(), 1)
  }

  const termsBtn = footer.getByRole('button', {
    name: 'Terms and privacy',
    exact: true,
  })
  const reportBtn = footer.getByRole('button', {
    name: 'Report content or a bug',
    exact: true,
  })

  await termsBtn.focus()
  await page.keyboard.press('Enter')
  const termsItem = footer.getByRole('menuitem', { name: 'Terms', exact: true })
  const privacyItem = footer.getByRole('menuitem', {
    name: 'Privacy',
    exact: true,
  })
  await termsItem.waitFor({ state: 'visible' })
  assert.equal(await focused(termsItem), true)
  await page.keyboard.press('ArrowDown')
  assert.equal(await focused(privacyItem), true)
  await page.keyboard.press('Escape')
  assert.equal(await focused(termsBtn), true)

  await reportBtn.click()
  const reportContentItem = footer.getByRole('menuitem', {
    name: 'Report content',
    exact: true,
  })
  await reportContentItem.waitFor({ state: 'visible' })
  await page.locator('h1').click()
  assert.equal(await reportBtn.getAttribute('aria-expanded'), 'false')
  const reportMenu = footer.getByRole('menu', {
    name: 'Report content or a bug',
  })
  assert.ok(((await reportMenu.boundingBox())?.width ?? 0) <= 1)

  await page.setViewportSize(viewport(375))
  await footer.scrollIntoViewIfNeeded()
  const heights = await footer.evaluate((el) =>
    Array.from(
      el.querySelectorAll(
        ':scope > div > a, :scope > div > button, :scope > div > div > button',
      ),
    ).map((node) => node.getBoundingClientRect().height),
  )
  for (const height of heights) {
    assert.ok(
      height >= 44,
      `Expected >= 44px tap target on phone, got ${height}`,
    )
  }
})
