// Proves a blocked Google bot-check script cannot stop sign-in (docs/ABUSE_PROTECTION.md).
// Build with: VITE_APPCHECK_SITE_KEY=testkey VITE_APPCHECK_IN_PRACTICE_MODE=1 npm run build:emulator
// Run against the emulator preview with Auth and Firestore emulators running.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'
const shots = process.env.AGENTLEMON_SHOTS || ''
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
const accounts = getAuth(initializeApp({ projectId: 'demo-agentlemon' }))
const password = 'a-practice-password'

// A stand-in for Google's script that behaves like the real one.
const FAKE_SCRIPT = `window.grecaptcha = { enterprise: {
  ready: (f) => f(), render: () => 1, execute: async () => 'fake-recaptcha-token' } }`

for (const mode of ['blocked', 'working'])
  for (const width of [1440, 375])
    test(`Sign-in finishes with Google's script ${mode}, ${width}px`, async (t) => {
      const browser = await chromium.launch({
        channel: process.env.CHROME_CHANNEL,
      })
      t.after(() => browser.close())
      const email = `appcheck-${mode}-${width}-${String(Date.now()).slice(-6)}@example.com`
      await accounts.createUser({ email, password, emailVerified: true })
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      page.setDefaultTimeout(15000)
      let scriptAsked = false
      await page.route('**/recaptcha/enterprise.js*', (route) => {
        scriptAsked = true
        return mode === 'blocked'
          ? route.abort('blockedbyclient')
          : route.fulfill({ contentType: 'text/javascript', body: FAKE_SCRIPT })
      })
      await page.route('**/firebaseappcheck.googleapis.com/**', (route) =>
        mode === 'blocked'
          ? route.abort()
          : route.fulfill({
              contentType: 'application/json',
              body: JSON.stringify({ token: 'fake-app-check', ttl: '3600s' }),
            }),
      )
      await page.addInitScript(() =>
        localStorage.setItem('agentlemon.firstVisit.seen', '1'),
      )
      const started = Date.now()
      await page.goto(`${preview}/skills/new`)
      await page.locator('input[type=email]').fill(email)
      await page.locator('input[type=password]').fill(password)
      await page.locator('button[type=submit]').click()
      await page.locator('input[type=email]').waitFor({ state: 'detached' })
      const seconds = (Date.now() - started) / 1000
      assert.ok(scriptAsked, 'the build did not ask for the Google script')
      assert.ok(seconds < 14, `sign-in took ${seconds}s`)
      const stacksStarted = Date.now()
      await page.goto(`${preview}/stacks`)
      // Signed-in Stacks content (a signed-out visitor never sees this).
      await page.getByText('popular items').waitFor({ timeout: 20000 })
      const stacksSeconds = (Date.now() - stacksStarted) / 1000
      assert.ok(stacksSeconds < 15, `Stacks took ${stacksSeconds}s`)
      if (shots)
        await page.screenshot({ path: `${shots}/stacks-${mode}-${width}.png` })
      console.log(
        `${mode} ${width}px: signed in after ${seconds.toFixed(1)}s, Stacks in ${stacksSeconds.toFixed(1)}s`,
      )
    })
