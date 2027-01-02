// Run with node --test against the local emulator preview. No sign-in needed.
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

async function visit(t, path, width, reducedMotion = 'no-preference') {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  })
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width, height: width === 375 ? 667 : 810 },
    reducedMotion,
    serviceWorkers: 'block',
  })
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === preview.origin
      ? route.continue()
      : route.abort(),
  )
  await page.goto(new URL(path, preview).href)
  await page.locator('main').waitFor()
  return {
    page,
    dialog: page.getByRole('dialog', {
      name: 'Confused? Try AgentLemon Academy',
    }),
    link: page.getByRole('link', { name: /Try AgentLemon Academy/ }),
    close: page.getByRole('button', { name: 'Minimize Academy prompt' }),
    mini: page.getByRole('link', { name: 'Open AgentLemon Academy' }),
    image: page.locator('img[src="/professor-lemon.svg"]'),
  }
}

async function checkPosition(page, target, width) {
  const box = await target.boundingBox()
  assert.ok(box.x > 0 && box.x + box.width <= width)
  assert.ok(box.y > page.viewportSize().height / 2)
  if (width === 375) {
    const tabs = await page.locator('[data-bottom-tabs]').boundingBox()
    assert.ok(box.y + box.height < tabs.y)
  }
}

for (const width of [375, 1440]) {
  test(`first visit slides aside and stays usable at ${width}px`, async (t) => {
    const { page, dialog, link, close, mini, image } = await visit(
      t,
      '/',
      width,
    )
    await dialog.waitFor()
    const start = await dialog.boundingBox()
    assert.ok(Math.abs(start.x + start.width / 2 - width / 2) < 2)
    assert.equal(
      await page.evaluate(() =>
        localStorage.getItem('agentlemon.firstVisit.seen'),
      ),
      null,
    )
    await dialog.waitFor({ state: 'detached', timeout: 8000 })
    await link.evaluate((el) =>
      Promise.all(
        el.parentElement.getAnimations().map((animation) => animation.finished),
      ),
    )
    await checkPosition(page, link, width)
    await checkPosition(page, image, width)
    assert.equal(await page.evaluate(() => document.body.style.overflow), '')
    await page.mouse.wheel(0, 280)
    await page.waitForFunction(() => scrollY > 0)
    await close.click()
    await mini.waitFor()
    await checkPosition(page, mini, width)
    assert.equal(await link.count(), 0)
    assert.equal(await close.count(), 0)
    // Nothing in the footer stays stuck under the prompt.
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    const miniBox = await mini.boundingBox()
    for (const item of await page.locator('body > div footer a').all()) {
      const box = await item.boundingBox()
      assert.ok(
        !box ||
          box.y + box.height <= miniBox.y ||
          box.x + box.width <= miniBox.x ||
          box.x >= miniBox.x + miniBox.width,
      )
    }
    await image.click()
    await page.waitForURL('**/academy')
    assert.equal(await image.count(), 0)
    await page.goBack()
    await mini.waitFor()
    await page.reload()
    await page.getByRole('heading', { name: 'Achieve More.' }).waitFor()
    assert.equal(await image.count(), 0)
  })
}

test('keyboard users can minimize and open the Academy without motion', async (t) => {
  const { page, dialog, link, close, mini, image } = await visit(
    t,
    '/',
    375,
    'reduce',
  )
  await dialog.waitFor()
  const focused = (target) =>
    target.evaluate((el) => document.activeElement === el)
  await page.keyboard.press('Tab')
  assert.ok(await focused(link))
  await page.keyboard.press('Shift+Tab')
  assert.ok(await focused(close))
  await page.keyboard.press('Tab')
  assert.ok(await focused(link))
  await page.keyboard.press('Escape')
  await mini.waitFor()
  assert.ok(await focused(mini))
  // Reduced motion leaves instant transitions that can linger for a frame.
  // Only one that takes real time counts as movement.
  assert.equal(
    await mini.evaluate(
      (el) =>
        el.parentElement
          .getAnimations()
          .filter((a) => a.effect.getComputedTiming().duration > 1).length,
    ),
    0,
  )
  await page.keyboard.press('Enter')
  await page.waitForURL('**/academy')
  assert.equal(await image.count(), 0)
  await page.goto(preview.href)
  await page.getByRole('heading', { name: 'Achieve More.' }).waitFor()
  assert.equal(await image.count(), 0)
})

for (const path of ['/academy', '/connect']) {
  test(`${path} never shows or consumes a first visit`, async (t) => {
    const { page, image, dialog } = await visit(t, path, 1440)
    await page.waitForLoadState('networkidle')
    assert.equal(await image.count(), 0)
    await page.goto(preview.href)
    await dialog.waitFor()
  })
}
