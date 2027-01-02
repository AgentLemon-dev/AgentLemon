import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { termsSaved } from './signedIn.mjs'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'
const shots = process.env.AGENTLEMON_SHOTS
const script = 'https://challenges.cloudflare.com/turnstile/v0/api.js?*'
const endpoint =
  'https://agentlemon-connector.lesslimit.workers.dev/human-check'
const fixtureKey = 'browser-practice-key'
const password = 'made-up-practice-password'
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const db = getFirestore(app)

function standIn(scenario) {
  return `
    let attempts = 0;
    window.turnstile = {
      render(parent, options) {
        if (options.action !== 'new-member' || options.appearance !== 'interaction-only') {
          throw new Error('Unexpected Turnstile configuration');
        }
        attempts++;
        setTimeout(() => {
          if (${JSON.stringify(scenario)} === 'retry' && attempts === 1) {
            options['error-callback']();
          } else if (${JSON.stringify(scenario)} === 'click') {
            options['before-interactive-callback']();
            const label = document.createElement('label');
            label.className = 'flex items-center gap-3 rounded-md border border-line p-3';
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.onchange = () => options.callback('practice-token');
            label.append(checkbox, 'Verify you are human');
            parent.append(label);
          } else {
            options.callback('practice-token');
          }
        }, 0);
        return 'practice-widget';
      },
      remove() {},
    };
  `
}

async function open(t, scenario, { width = 1440, dark = false } = {}) {
  const email = `sample-${scenario}-${width}-${dark}@example.invalid`
  const handle = `fern-${scenario}-${width}-${dark ? 'd' : 'l'}`
  const { uid } = await getAuth(app).createUser({
    email,
    password,
    displayName: 'Practice Member',
    emailVerified: true,
  })
  if (scenario === 'existing') {
    await db.doc(`users/${uid}`).set({
      handle,
      display_name: 'Practice member',
      avatar_url: null,
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`handles/${handle}`).set({ uid })
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  })
  t.after(() => browser.close())
  const page = await browser.newPage({
    viewport: { width, height: 820 },
    colorScheme: dark ? 'dark' : 'light',
    serviceWorkers: 'block',
  })
  await page.addInitScript(
    ({ enable, dark }) => {
      localStorage.setItem('agentlemon.firstVisit.seen', '1')
      localStorage.setItem('agentlemon.theme', dark ? 't5' : 't1')
      if (enable)
        sessionStorage.setItem('agentlemon-test-turnstile', 'practice-site-key')
    },
    { enable: scenario !== 'off', dark },
  )
  let requests = 0
  await page.route(script, async (route) => {
    requests++
    if (scenario === 'blocked' || scenario === 'watch-blocked')
      return route.abort()
    // Longer than the quiet wait, as on a slow phone.
    if (scenario === 'slow')
      await new Promise((resolve) => setTimeout(resolve, 9000))
    return route.fulfill({
      contentType: 'application/javascript',
      body: standIn(scenario),
    })
  })
  await page.route(endpoint, async (route) => {
    assert.deepEqual(route.request().postDataJSON(), {
      uid,
      token: 'practice-token',
    })
    const expires = Date.now() + 600_000
    const pass = createHash('sha256')
      .update(`${fixtureKey}:${uid}:${expires}`)
      .digest('hex')
      .toUpperCase()
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': new URL(preview).origin },
      json: { pass, expires },
    })
  })
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
  await page.goto(`${preview}/settings`)
  const username = page.getByLabel('Username', { exact: true })
  await username.waitFor()
  return { page, username, uid, handle, requests: () => requests }
}

async function mode(value) {
  const batch = db.batch()
  batch.set(db.doc('config/bot_check'), { key: fixtureKey, mode: value })
  batch.set(db.doc('config/bot_check_status'), { mode: value })
  await batch.commit()
}

test('practice profiles leave the check off unless the test opts in', async (t) => {
  await mode('watch')
  const { page, username, handle, uid, requests } = await open(t, 'off')
  await username.fill(handle)
  await page.getByRole('button', { name: 'Save username' }).click()
  await page.getByText(`@${handle}`, { exact: true }).waitFor()
  assert.equal(requests(), 0)
  assert.equal((await db.doc(`human_checks/${uid}`).get()).exists, false)
})

test('watch mode lets a member continue when the script is blocked', async (t) => {
  await mode('watch')
  const { page, username, handle, uid, requests } = await open(
    t,
    'watch-blocked',
  )
  await username.fill(handle)
  await page.getByRole('button', { name: 'Save username' }).click()
  await page.getByText(`@${handle}`, { exact: true }).waitFor()
  assert.equal(requests(), 1)
  assert.equal((await db.doc(`human_checks/${uid}`).get()).exists, false)
})

test('a slow connection gets a window and still passes', async (t) => {
  await mode('on')
  const { page, username, handle, uid } = await open(t, 'slow', { width: 375 })
  await username.fill(handle)
  await page.getByRole('button', { name: 'Save username' }).click()
  await page.getByText('Checking that you’re a person…').waitFor()
  await page.getByText(`@${handle}`, { exact: true }).waitFor()
  assert.equal((await db.doc(`human_checks/${uid}`).get()).exists, true)
})

for (const value of ['off', 'watch', 'on']) {
  test(`a like from someone without a username, check ${value}`, async (t) => {
    await mode(value)
    const skillId = 'binomial-option-pricing'
    await db.doc(`skills/${skillId}`).set({
      visibility: 'public',
      review_status: 'approved',
      owner_uid: 'someone-else',
      id: skillId,
      stats: { thumbs_up: 7, thumbs_down: 1, updated_at: '2027-01-01' },
    })
    const { page, uid, requests } = await open(t, `like-${value}`)
    await page.goto(`${preview}/skills/${skillId}`)
    await page.locator('button[title="Thumbs up"]').click()
    await page.getByRole('button', { name: 'Thumbs up, 8' }).waitFor()
    // The count shows before the server answers.
    for (let i = 0; i < 40; i++) {
      if ((await db.doc(`skills/${skillId}/votes/${uid}`).get()).exists) break
      await page.waitForTimeout(250)
    }
    assert.ok((await db.doc(`skills/${skillId}/votes/${uid}`).get()).exists)
    const member = await db.doc(`users/${uid}`).get()
    assert.equal(member.exists, value === 'on')
    assert.equal(requests(), value === 'on' ? 1 : 0)
  })
}

for (const scenario of ['automatic', 'click', 'retry', 'blocked', 'existing']) {
  const sizes =
    shots && ['click', 'blocked'].includes(scenario)
      ? [1440, 375].flatMap((width) =>
          [false, true].map((dark) => ({ width, dark })),
        )
      : [{ width: 375, dark: false }]
  for (const size of sizes) {
    test(`new member check: ${scenario} at ${size.width}px`, async (t) => {
      await mode('on')
      const { page, username, uid, handle, requests } = await open(
        t,
        scenario,
        size,
      )
      const dialog = page.getByRole('dialog', {
        name: /Quick check that you.re a person/,
      })
      const screenshot = async (name) => {
        if (shots)
          await page.screenshot({
            path: join(
              shots,
              `bot-${name}-${size.width}-${size.dark ? 'dark' : 'light'}.png`,
            ),
          })
      }
      assert.equal(requests(), 0)
      await username.fill(scenario === 'existing' ? 'sample-edited' : handle)
      await page
        .getByRole('button', {
          name: scenario === 'existing' ? 'Save changes' : 'Save username',
        })
        .click()
      if (scenario === 'click') {
        const box = dialog.getByRole('checkbox', {
          name: 'Verify you are human',
        })
        await box.waitFor()
        const bounds = await dialog.boundingBox()
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= size.width)
        await screenshot('click')
        await box.focus()
        await page.keyboard.press('Space')
      }
      if (scenario === 'retry' || scenario === 'blocked') {
        await dialog
          .getByRole('link', { name: 'support@agentlemon.dev' })
          .waitFor()
        assert.equal(await username.inputValue(), handle)
        assert.equal((await db.doc(`users/${uid}`).get()).exists, false)
        if (scenario === 'retry') {
          await dialog.getByRole('button', { name: 'Try again' }).click()
        } else {
          await screenshot('failed')
          assert.equal(requests(), 1)
          await dialog.getByRole('button', { name: 'Cancel' }).click()
          assert.equal(await username.inputValue(), handle)
          return
        }
      }
      await page
        .getByText(scenario === 'existing' ? '@sample-edited' : `@${handle}`, {
          exact: true,
        })
        .waitFor()
      assert.equal(requests(), scenario === 'existing' ? 0 : 1)
      assert.equal(
        (await db.doc(`human_checks/${uid}`).get()).exists,
        scenario !== 'existing',
      )
    })
  }
}

test('the production build contains no browser override for the test key', async () => {
  const { build } = await import('vite')
  const result = await build({
    mode: 'production',
    logLevel: 'error',
    build: { write: false, copyPublicDir: false },
  })
  const chunks = [result]
    .flat()
    .flatMap(({ output }) => output)
    .filter((entry) => entry.type === 'chunk')
  assert.ok(chunks.length)
  for (const chunk of chunks)
    assert.doesNotMatch(chunk.code, /agentlemon-test-turnstile/)
})
