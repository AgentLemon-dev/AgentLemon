// Run with node --test against an emulator preview built with a made-up id:
//   VITE_GA_MEASUREMENT_ID=G-TEST000000 npm run build:emulator
// Set AGENTLEMON_PREVIEW_NO_ID to a second preview, built without the id, to
// check that everything is off there too. Google's script is answered with an
// empty file, so nothing reaches Google. REAL_GTAG=1 loads the real script and
// still answers every message to Google here.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = new URL(
  process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173',
)
assert.ok(['localhost', '127.0.0.1'].includes(preview.hostname))
const FLAG = 'ga-disable-G-TEST000000'
const GOOGLE =
  /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net|\/g\/collect/
const SIZES = [
  { width: 375, height: 667 },
  { width: 1440, height: 810 },
]

async function open(t, viewport, { firstVisit = false } = {}) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  })
  t.after(() => browser.close())
  const context = await browser.newContext({
    viewport,
    serviceWorkers: 'block',
  })
  const google = []
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (GOOGLE.test(request.url())) {
      google.push(`${request.url()} ${request.postData() ?? ''}`)
      if (url.pathname === '/gtag/js') {
        if (process.env.REAL_GTAG === '1') return route.continue()
        return route.fulfill({ contentType: 'text/javascript', body: '' })
      }
      return route.fulfill({ status: 204, body: '' })
    }
    return url.hostname === preview.hostname ? route.continue() : route.abort()
  })
  if (!firstVisit)
    await context.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
  const page = await context.newPage()
  return { context, google, page, ...parts(page) }
}

const parts = (page) => ({
  bar: page.locator('[data-cookie-bar]'),
  dialog: page.getByRole('dialog', { name: 'Cookie choices' }),
  link: page
    .locator('footer')
    .getByRole('button', { name: 'Cookie choices', exact: true }),
})
const url = (path) => new URL(path, preview).href
const visit = async (page, path) => {
  await page.goto(url(path))
  await page.locator('main h1').first().waitFor()
  await page.waitForTimeout(400)
}
const gaCookies = async (context) =>
  (await context.cookies())
    .map(({ name }) => name)
    .filter((name) => name.startsWith('_ga'))
const sentEvents = (page) =>
  page.evaluate(() =>
    [...(window.dataLayer ?? [])]
      .map((entry) => Array.from(entry))
      .filter(([command]) => command === 'event' || command === 'set'),
  )
const hideTab = (page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      value: 'hidden',
      configurable: true,
    })
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pagehide'))
  })
/** Moves inside the app, without a reload. */
const move = async (page, path) => {
  await page.evaluate((to) => {
    history.pushState({}, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, path)
  await page.waitForTimeout(500)
}

for (const viewport of SIZES) {
  const at = `at ${viewport.width}px`

  test(`before an answer nothing from Google happens ${at}`, async (t) => {
    const { context, google, page, bar } = await open(t, viewport)
    for (const path of ['/', '/agents', '/skills']) {
      await visit(page, path)
      await bar.waitFor()
      await page.mouse.wheel(0, 600)
    }
    await hideTab(page)
    await page.waitForTimeout(500)
    assert.deepEqual(google, [])
    assert.deepEqual(await gaCookies(context), [])
    assert.equal(await page.evaluate(() => window.dataLayer), undefined)
  })

  test(`No thanks sends nothing and is remembered ${at}`, async (t) => {
    const { google, page, bar } = await open(t, viewport)
    await visit(page, '/')
    await bar.getByRole('button', { name: 'No thanks' }).click()
    await bar.waitFor({ state: 'detached' })
    await move(page, '/agents')
    await move(page, '/skills')
    await hideTab(page)
    for (const path of ['/', '/about']) {
      await visit(page, path)
      assert.equal(await bar.count(), 0)
    }
    assert.deepEqual(google, [])
  })

  test(`Allow loads one script and changing to No thanks stops it ${at}`, async (t) => {
    const { context, google, page, bar, dialog, link } = await open(t, viewport)
    await visit(page, '/')
    await bar.getByRole('button', { name: 'Allow' }).click()
    await bar.waitFor({ state: 'detached' })
    await page.waitForTimeout(500)
    await move(page, '/agents')
    const scripts = google.filter((line) => line.includes('/gtag/js'))
    assert.equal(scripts.length, 1)

    // Leftovers like the ones Google's own script writes.
    await page.evaluate(() => {
      document.cookie = '_ga=GA1.1.1.1; path=/'
      document.cookie = '_ga_TEST000000=GS1.1.1; path=/'
      document.cookie = 'keep=1; path=/'
    })
    await link.click()
    await dialog.getByText('Google Analytics is on.').waitFor()
    await dialog.getByRole('button', { name: 'No thanks' }).click()
    await dialog.getByText('Google Analytics is off.').waitFor()
    assert.equal(await page.evaluate((flag) => window[flag], FLAG), true)
    assert.deepEqual(await gaCookies(context), [])
    assert.ok((await context.cookies()).some(({ name }) => name === 'keep'))
    await dialog.getByRole('button', { name: 'Close' }).click()
    assert.ok(await link.evaluate((el) => document.activeElement === el))

    const before = google.length
    const queued = (await sentEvents(page)).length
    await move(page, '/skills')
    await move(page, '/about')
    await hideTab(page)
    await page.waitForTimeout(1500)
    assert.equal((await sentEvents(page)).length, queued)
    await visit(page, '/')
    assert.deepEqual(google.slice(before), [])
    assert.equal(await bar.count(), 0)

    // And back on again, without a reload.
    await link.click()
    await dialog.getByRole('button', { name: 'Allow' }).click()
    await dialog.getByText('Google Analytics is on.').waitFor()
    await page.waitForTimeout(500)
    assert.equal(google.length > before, true)
  })

  test(`No thanks in one tab stops the other ${at}`, async (t) => {
    const { context, page, bar } = await open(t, viewport)
    await visit(page, '/')
    await bar.getByRole('button', { name: 'Allow' }).click()
    const other = await context.newPage()
    await visit(other, '/agents')
    assert.equal(await other.evaluate((flag) => window[flag], FLAG), false)
    await parts(page).link.click()
    await parts(page).dialog.getByRole('button', { name: 'No thanks' }).click()
    await other.waitForFunction((flag) => window[flag] === true, FLAG)
  })

  test(`the AI app approval page is left alone ${at}`, async (t) => {
    const { google, page, bar, link } = await open(t, viewport)
    await page.goto(url('/connect?state=secret123'))
    await link.waitFor()
    assert.equal(await bar.count(), 0)
    await visit(page, '/')
    await bar.getByRole('button', { name: 'Allow' }).click()
    await page.waitForTimeout(500)
    const before = google.length
    await page.goto(url('/connect?state=secret123'))
    await link.waitFor()
    await page.waitForTimeout(800)
    assert.deepEqual(google.slice(before), [])
  })

  test(`private names never reach Google ${at}`, async (t) => {
    const { google, page, bar } = await open(t, viewport)
    await visit(page, '/')
    await bar.getByRole('button', { name: 'Allow' }).click()
    for (const path of [
      '/agents/my-secret-plan',
      '/skills/my-secret-plan',
      '/councils/my-secret-plan?mine',
      '/stacks/my-secret-plan',
      '/u/jane-doe',
      '/rooms/my-secret-plan',
      '/search?q=hidden+words',
      '/typo/my-secret-plan',
    ])
      await move(page, path)
    await page.waitForTimeout(1500)
    const seen = JSON.stringify([await sentEvents(page), google])
    assert.ok(seen.includes('/agents/not-public'))
    for (const secret of ['my-secret-plan', 'jane-doe', 'hidden'])
      assert.ok(!seen.includes(secret), `${secret} was sent`)
  })

  test(`both answers weigh the same and cover nothing ${at}`, async (t) => {
    const { page, bar } = await open(t, viewport, { firstVisit: true })
    await page.goto(url('/'))
    await page.getByRole('dialog', { name: /Confused/ }).waitFor()
    await page
      .getByRole('button', { name: 'Minimize Academy prompt' })
      .click({ timeout: 10_000 })
    const look = (name) =>
      bar.getByRole('button', { name }).evaluate((el) => {
        const box = el.getBoundingClientRect()
        const css = getComputedStyle(el)
        return {
          width: Math.round(box.width),
          height: Math.round(box.height),
          style: [css.color, css.backgroundColor, css.fontWeight, css.border],
        }
      })
    const no = await look('No thanks')
    assert.deepEqual(no, await look('Allow'))
    assert.ok(no.height >= 44)
    for (const path of ['/', '/enterprise', '/agents']) {
      await visit(page, path)
      const strip = await bar.boundingBox()
      for (const selector of [
        'header',
        '[data-bottom-tabs]',
        'main',
        'a[aria-label="Open AgentLemon Academy"]',
      ])
        for (const other of await page.locator(selector).all()) {
          const box = await other.boundingBox()
          if (!box) continue
          assert.ok(
            box.y + box.height <= strip.y + 1 ||
              box.y >= strip.y + strip.height - 1 ||
              box.x + box.width <= strip.x ||
              box.x >= strip.x + strip.width,
            `${selector} overlaps the question on ${path}`,
          )
        }
      const wide = await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      )
      assert.ok(wide <= 0, `${path} slides sideways`)
    }
  })

  test(
    `without an id nothing is asked or loaded ${at}`,
    { skip: !process.env.AGENTLEMON_PREVIEW_NO_ID },
    async (t) => {
      const { google, page, bar, dialog, link } = await open(t, viewport)
      await page.goto(process.env.AGENTLEMON_PREVIEW_NO_ID)
      await link.click()
      await dialog.getByText('nothing to choose').waitFor()
      assert.equal(await dialog.getByRole('button').count(), 1)
      assert.equal(await bar.count(), 0)
      assert.deepEqual(google, [])
    },
  )
}
