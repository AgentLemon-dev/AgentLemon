// Run against a preview build (`npm run build:emulator`, `npx vite preview`).
// On a phone, leaving Agents and coming back must not leave the page blank.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const { chromium, devices } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'

const screens = {
  phone: devices['iPhone 13'],
  'small phone': { viewport: { width: 320, height: 640 }, isMobile: true },
  desktop: { viewport: { width: 1440, height: 900 } },
}

for (const [name, options] of Object.entries(screens)) {
  test(`Agents shows again on a return visit, ${name}`, async () => {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage(options)
      const open = (label) =>
        page
          .locator('a:visible', { hasText: new RegExp(`^\\s*${label}\\s*$`) })
          .first()
          .click()
      // The list's own section: it must actually be faded in, not just present.
      const shown = () =>
        page.waitForFunction(
          () => {
            const heading = document.querySelector('main h1')
            if (heading?.textContent !== 'Explore agents') return false
            for (let node = heading; node; node = node.parentElement)
              if (Number(getComputedStyle(node).opacity) < 0.99) return false
            return true
          },
          null,
          { timeout: 5000 },
        )

      await page.goto(`${preview}/agents`)
      await page.locator('main li').first().waitFor()
      await shown()
      await open('Skills')
      await page.waitForURL(/\/skills/)
      await open('Agents')
      await shown()

      // The list really was tall enough to be the failing case on phones.
      const height = await page.evaluate(
        () => document.querySelector('main').offsetHeight / window.innerHeight,
      )
      if (name !== 'desktop') assert.ok(height > 20, `only ${height} screens`)
    } finally {
      await browser.close()
    }
  })
}
