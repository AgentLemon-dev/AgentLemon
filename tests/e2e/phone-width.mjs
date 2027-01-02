// Run against the emulator preview with Auth and Firestore emulators running.
// Nothing may be wider than a phone screen (which makes the page slide
// sideways), and the Save explanation must still work where it shows.
import assert from 'node:assert/strict'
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
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const accounts = getAuth(app)
const db = getFirestore(app)
const password = 'a-practice-password'

async function person(handle) {
  const email = `${handle}@example.com`
  const { uid } = await accounts
    .getUserByEmail(email)
    .catch(() => accounts.createUser({ email, password, emailVerified: true }))
  await db.doc(`users/${uid}`).set({
    handle,
    display_name: handle,
    avatar_url: null,
    created_at: FieldValue.serverTimestamp(),
  })
  await db.doc(`handles/${handle}`).set({ uid })
  return email
}

// The longest usernames allowed, in the widest letters.
const mine = 'w'.repeat(30)
const theirs = 'm'.repeat(30)

async function fits(page, path, width) {
  await page.goto(`${preview}${path}`)
  await page.locator('main').first().waitFor()
  await page.waitForTimeout(800)
  const wide = await page.evaluate((width) => {
    // Rows that scroll or clip on purpose do not move the page.
    const contained = (el) => {
      for (
        let p = el.parentElement;
        p && p !== document.body;
        p = p.parentElement
      )
        if (getComputedStyle(p).overflowX !== 'visible') return true
      return false
    }
    const found = [...document.querySelectorAll('body *')]
      .filter((el) => {
        const box = el.getBoundingClientRect()
        return box.width && box.right > width + 1 && !contained(el)
      })
      .map((el) => `${el.tagName} ${el.getAttribute('class')}`)
    if (document.documentElement.scrollWidth > width) found.push('page')
    return found.slice(0, 3)
  }, width)
  assert.deepEqual(wide, [], `${path} is wider than ${width}px`)
}

const open = [
  '/',
  '/agents',
  '/skills',
  '/skills/dcf-valuation-model',
  '/skills/lbo-model',
  '/agents/sec-10k-auditor',
  '/councils',
  '/councils/bug-fix-council',
  '/academy',
  '/settings',
]

test('nothing is wider than a phone screen', async (t) => {
  await person(mine)
  const email = await person(theirs).then(() => person(mine))
  const browser = await chromium.launch()
  t.after(() => browser.close())
  for (const width of [320, 375]) {
    for (const signedIn of [false, true]) {
      const page = await browser.newPage({
        viewport: { width, height: 740 },
        isMobile: true,
        hasTouch: true,
      })
      await page.addInitScript(() =>
        localStorage.setItem('agentlemon.firstVisit.seen', '1'),
      )
      if (signedIn) {
        await page.goto(`${preview}/skills/new`)
        await page.locator('input[type=email]').fill(email)
        await page.locator('input[type=password]').fill(password)
        await page
          .getByRole('checkbox', { name: /I agree to the Terms/ })
          .check()
        await page.locator('button[type=submit]').click()
        await page.locator('[data-bottom-tabs] a[href="/me"]').waitFor()
        await termsSaved(page)
      }
      for (const path of open) await fits(page, path, width)
      if (signedIn)
        for (const path of ['/stacks', '/me', `/u/${theirs}`])
          await fits(page, path, width)
      // Tapping the info button still opens the explanation.
      await page.goto(`${preview}/skills/lbo-model`)
      await page.getByRole('button', { name: /What does Save do/ }).click()
      const dialog = page.getByRole('dialog', {
        name: 'What Save does',
      })
      await dialog
        .getByText('Puts your own private copy', { exact: false })
        .waitFor()
      await page.close()
    }
  }
})

test('the Save card still opens on hover and keyboard focus', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.addInitScript(() =>
    localStorage.setItem('agentlemon.firstVisit.seen', '1'),
  )
  await page.goto(`${preview}/skills/lbo-model`)
  const button = page.getByRole('button', { name: 'Save', exact: true }).first()
  const card = page.getByRole('tooltip').filter({ hasText: 'private copy' })
  await button.hover()
  await card.waitFor({ state: 'visible' })
  await page.mouse.move(0, 0)
  await card.waitFor({ state: 'hidden' })
  await button.focus()
  await card.waitFor({ state: 'visible' })
})
