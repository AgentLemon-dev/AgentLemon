// Uploads through the real site, the real security rules and the real review
// job, with only the Google verdict replaced. pictures.mjs fakes the services,
// so it cannot see a refused upload or a hand-over between two checks.
// `npm run test:e2e` runs it with the others, on every change.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test, { after, before } from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getStorage } from 'firebase-admin/storage'
import { termsSaved } from './signedIn.mjs'

process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199'
const { runQueue } = await import('../../scripts/pictureReview.ts')
const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const site = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'
const app = initializeApp({ projectId: 'demo-agentlemon' })
const accounts = getAuth(app)
const db = getFirestore(app)
const bucket = getStorage(app).bucket('demo-agentlemon.firebasestorage.app')
const password = 'a-practice-password'
const red = [197, 44, 46]
const green = [38, 151, 76]
const banner = 'main .pf-hand > [data-own-look] > .bg-cover'
const photo = 'main .pf-hand img[data-avatar]'

let browser
before(async () => {
  await db.doc('config/pictures').set({ enabled: true })
  browser = await chromium.launch()
})
after(() => browser.close())

async function open(name, { uploadsToday, width = 1440 } = {}) {
  const handle = name + Date.now().toString(36)
  const email = handle + '@example.invalid'
  const { uid } = await accounts.createUser({
    email,
    password,
    emailVerified: true,
  })
  await db.doc('users/' + uid).set({
    handle,
    display_name: 'Sample person',
    avatar_url: null,
    created_at: FieldValue.serverTimestamp(),
  })
  await db.doc('handles/' + handle).set({ uid })
  if (uploadsToday)
    await db.doc('picture_jobs/' + uid).set({
      kind: 'photo',
      state: 'approved',
      count: uploadsToday,
      at: Timestamp.now(),
    })
  const context = await browser.newContext({ viewport: { width, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  page.on('dialog', (dialog) => dialog.accept())
  await page.addInitScript(() => {
    localStorage.setItem('agentlemon.firstVisit.seen', '1')
    localStorage.setItem('agentlemon.cookieChoice', '{"v":1,"choice":"deny"}')
  })
  await page.goto(site + '/u/' + handle)
  await page.getByRole('button', { name: 'Sign in' }).first().click()
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('dialog').getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  // Leaving before this is saved brings up the Terms prompt on the next page.
  await termsSaved(page)
  await page.goto(site + '/me')
  return { page, uid }
}

async function send(page, kind, rgb, timeout) {
  const dialog = page.getByRole('dialog', { name: 'Edit profile' })
  if (!(await dialog.isVisible()))
    await page
      .getByRole('button', { name: 'Edit profile', exact: true })
      .click()
  const png = await page.evaluate((rgb) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1600
    canvas.height = 800
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = `rgb(${rgb.join(',')})`
    ctx.fillRect(0, 0, 1600, 800)
    return canvas.toDataURL('image/png').split(',')[1]
  }, rgb)
  await dialog.getByLabel('Upload ' + kind).setInputFiles({
    name: 'shape.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  })
  const submit = dialog.getByRole('button', { name: 'Send ' + kind })
  await submit.click()
  await submit.waitFor({ state: 'detached', timeout })
}

/** True when the picture on the profile is mostly this color. */
const shows = (page, selector, rgb) =>
  page.evaluate(
    async ({ selector, rgb }) => {
      const el = [...document.querySelectorAll(selector)].find(
        (node) => node.getBoundingClientRect().width > 0,
      )
      if (!el) return false
      const image = new Image()
      image.src = el.src || getComputedStyle(el).backgroundImage.slice(5, -2)
      try {
        await image.decode()
      } catch {
        return false
      }
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0, 1, 1)
      const pixel = ctx.getImageData(0, 0, 1, 1).data
      return rgb.every((part, i) => Math.abs(part - pixel[i]) < 12)
    },
    { selector, rgb },
  )

async function until(check, label, ms = 15_000) {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) assert.fail('Timed out: ' + label)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

const review = (answer = 'approved') => runQueue(db, bucket, async () => answer)
const job = async (uid) => (await db.doc('picture_jobs/' + uid).get()).data()

const both = async (page, bannerRgb, photoRgb) =>
  (await shows(page, banner, bannerRgb)) && (await shows(page, photo, photoRgb))

/** Every frame from now on must keep a picture, never a preset or a gap. */
async function watchForGaps(page) {
  await page.evaluate(() => {
    window.gaps = []
    const look = () => {
      for (const el of document.querySelectorAll(
        'main .pf-hand [data-picture-state]',
      ))
        if (
          el.getBoundingClientRect().width &&
          el.dataset.pictureState !== 'upload'
        )
          window.gaps.push(el.dataset.pictureState)
    }
    new MutationObserver(look).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
    })
  })
}
const gaps = (page) => page.evaluate(() => window.gaps)
const closeEditor = (page) =>
  page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click()

for (const [first, second, width] of [
  ['photo', 'banner', 1440],
  ['banner', 'photo', 375],
])
  test(`${first} then ${second}: both stay through a reload and both checks`, async () => {
    const { page, uid } = await open('both', { width })
    const rgb = { photo: green, banner: red }
    await send(page, first, rgb[first])
    await send(page, second, rgb[second])
    await closeEditor(page)
    await until(() => both(page, red, green), 'both show at once')
    await until(async () => (await job(uid))?.kind === first, first + ' sent')

    // The second one has not left this browser. This used to lose it.
    const presets = []
    await page.exposeFunction('sawPreset', () => presets.push(1))
    await page.addInitScript(() =>
      new MutationObserver(() => {
        for (const el of document.querySelectorAll(
          'main .pf-hand [data-picture-state="preset"]',
        ))
          if (el.getBoundingClientRect().width) window.sawPreset()
      }).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
      }),
    )
    await page.reload()
    await until(() => both(page, red, green), 'both show after the reload')
    assert.equal(presets.length, 0, 'the old preset never flashes')

    await watchForGaps(page)
    await until(async () => !!(await job(uid)).id, 'upload arrived')
    await until(async () => {
      await review()
      return (await job(uid)).kind === second
    }, second + ' takes its turn')
    assert.ok(await both(page, red, green))
    await until(async () => {
      await review()
      return (await job(uid)).state === 'approved'
    }, second + ' approved')
    await page.waitForTimeout(2000)
    assert.ok(await both(page, red, green))
    assert.deepEqual(await gaps(page), [])
    assert.equal((await job(uid)).count, 2, 'nothing was sent twice')

    await page.reload()
    await until(() => both(page, red, green), 'both show once approved')
    await page.close()
  })

test('an upload cut off by a reload is finished', async () => {
  const { page, uid } = await open('cut')
  // Let the ticket through and hold the file, then reload.
  let hold = true
  await page.route('**/v0/b/**', (route) =>
    hold && route.request().method() === 'POST' ? undefined : route.continue(),
  )
  await send(page, 'banner', red)
  await until(async () => (await job(uid))?.state === 'pending', 'ticket')
  const file = bucket.file(`waiting/${uid}/${(await job(uid)).id}`)
  assert.equal((await file.exists())[0], false)
  hold = false
  await page.reload()
  await until(() => shows(page, banner, red), 'banner shows')
  await until(async () => {
    await review()
    return (await job(uid)).state === 'approved'
  }, 'approved')
  assert.equal((await job(uid)).count, 1)
  await page.waitForTimeout(1000)
  assert.ok(await shows(page, banner, red))
  await page.close()
})

test('the daily limit is explained instead of losing the picture later', async () => {
  const { page, uid } = await open('limit', { uploadsToday: 9 })
  await send(page, 'photo', green)
  await assert.rejects(
    send(page, 'banner', red, 2000),
    'the crop stays open with the reason',
  )
  await page.getByText(/reached today's limit of 10 picture uploads/).waitFor()
  await until(async () => (await job(uid)).count === 10, 'photo sent')
  await page.close()
})

test('a limit reached in another tab says so where the picture was', async () => {
  const { page, uid } = await open('tab', { uploadsToday: 8 })
  await send(page, 'photo', green)
  await send(page, 'banner', red)
  await closeEditor(page)
  await until(async () => !!(await job(uid))?.id, 'photo sent')
  await db.doc('picture_jobs/' + uid).update({ count: 10 })
  await until(async () => {
    await review()
    return (await job(uid)).state === 'approved'
  }, 'photo approved')
  await page
    .getByText(/^The banner was not uploaded\. You've reached/)
    .waitFor()
  assert.ok(await shows(page, photo, green))
  await page.close()
})

const problem = (page) =>
  page.getByText(/Could not upload|was not uploaded|can't be used/).count()

test('two open tabs send the waiting picture once, without an error', async () => {
  const { page, uid } = await open('two')
  await send(page, 'photo', green)
  await send(page, 'banner', red)
  await closeEditor(page)
  await until(async () => !!(await job(uid))?.id, 'photo sent')
  const other = await page.context().newPage()
  await other.goto(site + '/me')
  await until(() => both(other, red, green), 'the other tab shows both')
  // Both tabs hold the banner when the photo's check ends.
  await until(async () => {
    await review()
    return (await job(uid)).kind === 'banner'
  }, 'banner takes its turn')
  await page.waitForTimeout(1500)
  await until(async () => {
    await review()
    return (await job(uid)).state === 'approved'
  }, 'banner approved')
  await page.waitForTimeout(1500)
  assert.equal((await job(uid)).count, 2)
  for (const tab of [page, other]) {
    assert.ok(await both(tab, red, green))
    assert.equal(await problem(tab), 0)
  }
  await page.context().close()
})

test('a tab opened during a slow upload leaves that upload alone', async () => {
  const { page, uid } = await open('slow')
  await page.route('**/v0/b/**', async (route) => {
    if (route.request().method() === 'POST') await page.waitForTimeout(4000)
    await route.continue()
  })
  await send(page, 'banner', red)
  await closeEditor(page)
  await until(async () => (await job(uid))?.state === 'pending', 'ticket')
  const other = await page.context().newPage()
  await other.goto(site + '/me')
  await until(() => shows(other, banner, red), 'the other tab shows it')
  await page.waitForTimeout(5000)
  await until(async () => {
    await review()
    return (await job(uid)).state === 'approved'
  }, 'banner approved')
  await page.waitForTimeout(1500)
  assert.equal((await job(uid)).count, 1)
  for (const tab of [page, other]) {
    assert.ok(await shows(tab, banner, red))
    assert.equal(await problem(tab), 0)
  }
  await page.context().close()
})

const blue = [20, 90, 170]
for (const [kind, other] of [
  ['banner', 'photo'],
  ['photo', 'banner'],
])
  test(`"Your ${kind} was removed" goes away once a new one passes`, async () => {
    const { page, uid } = await open('note')
    const selector = kind === 'banner' ? banner : photo
    const note = page.getByText(`Your ${kind} was removed.`, { exact: true })
    const upload = async (which, rgb, answer) => {
      await send(page, which, rgb)
      await closeEditor(page)
      await until(async () => {
        const now = await job(uid)
        if (now?.kind !== which || now.state !== 'pending') return false
        const file = bucket.file(`waiting/${uid}/${now.id}`)
        return (await file.exists())[0]
      }, which + ' waits')
      // Time for a note that is cleared too early to disappear.
      await page.waitForTimeout(500)
      const whileWaiting = await note.count()
      await review(answer)
      assert.equal((await job(uid)).state, answer)
      return whileWaiting
    }

    await upload(kind, red, 'approved')
    const image = db.doc(`picture_images/${uid}_${kind}`)
    const { hash } = (await image.get()).data()
    await db.doc('picture_bans/' + hash).set({ locked: false, pending: true })
    await review()
    await note.waitFor()

    // Another kind, a rejected picture and a waiting one all leave it up.
    assert.equal(await upload(other, green, 'approved'), 1)
    await page.waitForTimeout(500)
    assert.equal(await note.count(), 1)
    assert.equal(await upload(kind, green, 'rejected'), 1)
    await page.getByText(/can't be used/).waitFor()
    assert.equal(await note.count(), 1)
    assert.equal(await upload(kind, blue, 'approved'), 1)
    await note.waitFor({ state: 'detached' })
    await until(() => shows(page, selector, blue), 'the new one shows')
    await page.reload()
    await until(() => shows(page, selector, blue), 'it shows after a reload')
    assert.equal(await note.count(), 0)
    await page.context().close()
  })

test('signing out clears a waiting picture from this browser', async () => {
  const { page } = await open('out')
  await send(page, 'photo', green)
  await send(page, 'banner', red)
  await closeEditor(page)
  const kept = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const open = indexedDB.open('agentlemon-picture-outbox')
          open.onsuccess = () => {
            const all = open.result
              .transaction('pictures')
              .objectStore('pictures')
              .getAllKeys()
            all.onsuccess = () => {
              open.result.close()
              resolve(all.result.length)
            }
          }
        }),
    )
  await until(async () => (await kept()) === 1, 'the banner is kept')
  await page.goto(site + '/settings')
  await page.getByRole('button', { name: 'Sign out' }).first().click()
  await page
    .getByRole('button', { name: 'Sign out', exact: true })
    .last()
    .click()
  await until(async () => (await kept()) === 0, 'nothing is kept')
  await page.close()
})
