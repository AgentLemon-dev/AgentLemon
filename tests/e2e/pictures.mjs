// Run with Vite in emulator mode. Firebase rules are checked separately in
// tests/pictures.emulator.ts, including a non-owner's direct Storage read.
import { chromium, webkit } from '../../logs/node_modules/playwright/index.mjs'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { checkPicturePresets } from './picturePresets.mjs'
import {
  actors,
  inboxPath,
  origin,
  pictureFixture,
  profilePath,
  profileReport,
} from './pictureFixture.mjs'

const screenshotDir =
  process.env.PICTURE_SCREEN_DIR || 'docs/verification/profile-pictures'
const banner = 'main .pf-hand > [data-own-look] > .bg-cover'
const photo = 'main .pf-hand img[data-avatar]'
const editBanner =
  '[role="dialog"] button[aria-label="Uploaded banner"] .bg-cover'
const editPhoto = '[role="dialog"] img[data-avatar]'
const color = {
  blue: [22, 95, 179],
  red: [197, 44, 46],
  green: [38, 151, 76],
}
const rejection = "This picture can't be used. Try a different one."
const failure = "We couldn't check this picture. Try uploading it again."
const navPhoto = '[data-site-header] a[href="/me"] img[data-avatar]'
const privatePreview = 'Only you can see the new picture while it waits.'

async function sampleJpeg(page, rgb) {
  const jpeg = await page.evaluate((rgb) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1800
    canvas.height = 900
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = `rgb(${rgb.join(',')})`
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    // Generated shapes along both edges make it possible to judge the crop.
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = i % 2 ? '#f3c76e' : '#e6f5f1'
      ctx.beginPath()
      ctx.arc(
        i * 138,
        (i % 2 ? 0.79 : 0.21) * canvas.height,
        40,
        0,
        Math.PI * 2,
      )
      ctx.fill()
    }
    ctx.fillStyle = '#223550'
    ctx.fillRect(0, 0, 1800, 45)
    ctx.fillRect(0, 850, 1800, 50)
    return canvas.toDataURL('image/jpeg').split(',')[1]
  }, rgb)
  return Buffer.from(jpeg, 'base64')
}

function withExif(jpeg) {
  // EXIF GPS directory with a fictional latitude.
  const exif = Buffer.from(
    '45786966000049492a0008000000010025880400010000001a0000000000000002000100020000004e00000002000500030000003800000000000000010000000100000010000000010000000300000001000000',
    'hex',
  )
  return Buffer.concat([
    jpeg.subarray(0, 2),
    Buffer.from([255, 225, 0, exif.length + 2]),
    exif,
    jpeg.subarray(2),
  ])
}

async function hasColor(page, selector, expected) {
  await page.waitForFunction(
    async ({ selector, expected }) => {
      const el = Array.from(document.querySelectorAll(selector)).find(
        (node) => node.getBoundingClientRect().width > 0,
      )
      if (!el) return false
      const image = new Image()
      image.src =
        el instanceof HTMLImageElement
          ? el.src
          : getComputedStyle(el).backgroundImage.slice(5, -2)
      try {
        await image.decode()
      } catch {
        return false
      }
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, image.width / 2, image.height / 2, 1, 1, 0, 0, 1, 1)
      const pixel = ctx.getImageData(0, 0, 1, 1).data
      return expected.every((part, i) => Math.abs(part - pixel[i]) < 12)
    },
    { selector, expected },
  )
}

async function open(page, path) {
  await page.goto(origin + path, { waitUntil: 'commit' })
  await page.getByRole('main').waitFor()
}

async function edit(page) {
  await page.getByRole('button', { name: 'Edit profile', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit profile' })
  await dialog.waitFor()
  return dialog
}

async function choose(dialog, kind, jpeg) {
  await dialog.getByLabel('Upload ' + kind).setInputFiles({
    name: 'shapes.jpg',
    mimeType: 'image/jpeg',
    buffer: withExif(jpeg),
  })
}

async function send(page, dialog, kind, jpeg, queued = false) {
  await choose(dialog, kind, jpeg)
  await dialog.getByRole('slider', { name: 'Zoom' }).press('ArrowRight')
  await dialog.getByLabel('Horizontal').press('ArrowLeft')
  if (kind === 'banner') {
    const frame = await dialog.getByLabel('Computer banner crop').boundingBox()
    assert.ok(Math.abs(frame.width / frame.height - 77 / 17.625) < 0.02)
  }
  const before = await page.evaluate(() => window.pictureTestSends ?? 0)
  const submit = dialog.getByRole('button', { name: 'Send ' + kind })
  await submit.click()
  await submit.waitFor({ state: 'detached' })
  if (queued) return
  await waitForSent(page, kind, before)
  const actual = await page.evaluate(async () => {
    const blob = window.pictureTestSent
    const image = await createImageBitmap(blob)
    const result = [
      image.width,
      image.height,
      blob.size,
      (await blob.text()).includes('Exif'),
    ]
    image.close()
    return result
  })
  assert.deepEqual(
    actual.slice(0, 2),
    kind === 'banner' ? [1600, 500] : [512, 512],
  )
  assert.ok(!actual[3] && actual[2] <= (kind === 'banner' ? 500_000 : 200_000))
}

async function waitForSent(page, kind, before = 0) {
  await page.waitForFunction(
    ({ kind, before }) =>
      window.pictureTestSentKind === kind && window.pictureTestSends > before,
    { kind, before },
  )
}

async function watchFrames(page, own) {
  await page.addInitScript((own) => {
    const frames = []
    window.pictureFrames = frames
    window.photoFrames = []
    const add = () => {
      for (const el of document.querySelectorAll(
        'main .pf-hand [data-picture-state]' +
          (own ? ', header a[href="/me"] [data-picture-state]' : ''),
      )) {
        if (el.getBoundingClientRect().width) {
          frames.push(el.dataset.pictureState)
          if (el.hasAttribute('data-avatar'))
            window.photoFrames.push(el.dataset.pictureState)
        }
      }
    }
    window.snapshotPictureFrames = add
    new MutationObserver(add).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-picture-state'],
    })
  }, own)
}

async function withoutPreset(page, requireLoading = false) {
  await page.waitForFunction(() => window.pictureFrames?.includes('upload'))
  const { frames, current } = await page.evaluate(() => {
    window.snapshotPictureFrames()
    return {
      frames: window.pictureFrames,
      current: Array.from(
        document.querySelectorAll('main .pf-hand [data-picture-state]'),
      ).map((el) => [
        el.nodeName,
        el.dataset.pictureState,
        el.getBoundingClientRect().width,
      ]),
    }
  })
  assert.ok(
    frames.includes('upload'),
    JSON.stringify({ frames: frames.slice(-10), current }),
  )
  if (requireLoading) assert.ok(frames.includes('loading'))
  assert.equal(frames.includes('preset'), false)
}

const saved = (dialog) =>
  dialog.getByRole('button', { name: 'Save profile', exact: true }).click()
const selected = (dialog, kind) =>
  dialog.getByRole('button', { name: 'Uploaded ' + kind, exact: true })

const row = (page, number) =>
  page.locator('article').filter({
    has: page.getByRole('heading', { name: new RegExp('^' + number) }),
  })

await mkdir(screenshotDir, { recursive: true })

for (const engine of process.argv.includes('--chromium')
  ? [chromium]
  : [chromium, webkit]) {
  const browser = await engine.launch(
    engine === chromium && process.env.CHROMIUM
      ? { executablePath: process.env.CHROMIUM }
      : {},
  )
  try {
    for (const width of [375, 1440, 1920]) {
      for (const theme of ['light', 'dark']) {
        if (width !== 1920)
          await checkPicturePresets(browser, width, theme, screenshotDir)
        const fullFlow = width === 375 && theme === 'light'
        const fixture = pictureFixture()
        fixture.delayApproved(550)
        const pages = []
        const pageErrors = []
        const confirmations = []
        let declineConfirmation = false
        async function makePage(actor) {
          const page = await browser.newPage({
            viewport: { width, height: 900 },
            hasTouch: width === 375,
          })
          pages.push(page)
          page.setDefaultTimeout(30_000)
          page.on('pageerror', (error) => pageErrors.push(error.message))
          page.on('dialog', async (dialog) => {
            confirmations.push(dialog.message())
            if (declineConfirmation) {
              declineConfirmation = false
              await dialog.dismiss()
            } else {
              await dialog.accept()
            }
          })
          await fixture.prepare(page, actor, theme)
          if (actor === actors.owner || actor === actors.member)
            await watchFrames(page, actor === actors.owner)
          return page
        }
        const snap = async (page, stage) => {
          await page.evaluate(() => document.fonts.ready)
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            ),
            false,
          )
          await page.screenshot({
            path: `${screenshotDir}/flow-${engine.name()}-${width}-${theme}-${stage}.png`,
            animations: 'disabled',
            mask:
              stage === 'top-bar' && width === 375
                ? [page.getByText('sample@example.invalid', { exact: true })]
                : [],
            maskColor: theme === 'light' ? '#ffffff' : '#141522',
          })
        }
        try {
          const owner = await makePage(actors.owner)
          const member = await makePage(actors.member)
          const admin = await makePage(actors.admin)
          const guest = fullFlow ? await makePage(null) : null
          const blue = await sampleJpeg(owner, color.blue)
          const red = await sampleJpeg(owner, color.red)
          const green = await sampleJpeg(owner, color.green)
          await fixture.seed('banner', Array.from(blue))
          await fixture.seed('photo', Array.from(blue))
          await open(owner, '/me')
          await open(member, profilePath)
          if (guest) await open(guest, profilePath)

          await hasColor(owner, banner, color.blue)
          await hasColor(member, banner, color.blue)
          const frame = await member
            .locator('main .pf-hand > [data-own-look]')
            .boundingBox()
          assert.equal(
            Math.round(frame.height),
            width === 375 ? 112 : width === 1440 ? 282 : 306,
          )
          await member
            .getByRole('heading', { name: 'Sample profile', exact: true })
            .waitFor()
          await hasColor(member, photo, color.blue)
          await withoutPreset(owner, true)
          await withoutPreset(member, true)
          await snap(member, 'profile')
          if (guest)
            assert.equal(await guest.locator(banner + ', ' + photo).count(), 0)

          let dialog = await edit(owner)
          await hasColor(owner, editBanner, color.blue)
          await hasColor(owner, editPhoto, color.blue)
          await send(owner, dialog, 'banner', red)
          await hasColor(owner, editBanner, color.red)
          await hasColor(owner, banner, color.red)
          await hasColor(member, banner, color.blue)
          const sentBefore = fixture.calls.filter(
            (call) => call.action === 'send',
          ).length
          await send(owner, dialog, 'photo', green, true)
          await hasColor(owner, editPhoto, color.green)
          await hasColor(owner, photo, color.green)
          await hasColor(member, photo, color.blue)
          assert.equal(
            fixture.calls.filter((call) => call.action === 'send').length,
            sentBefore,
          )
          assert.equal(
            await selected(dialog, 'photo').getAttribute('aria-pressed'),
            'true',
          )
          assert.equal(
            await selected(dialog, 'banner').getAttribute('aria-pressed'),
            'true',
          )
          assert.equal(
            await dialog
              .getByRole('button', { name: 'Blue ripple', exact: true })
              .getAttribute('aria-pressed'),
            'false',
          )
          assert.equal(
            await dialog
              .getByRole('button', { name: 'Theme color', exact: true })
              .getAttribute('aria-pressed'),
            'false',
          )
          await dialog.getByText(privatePreview).waitFor()
          // The waiting photo is saved in the browser, so leaving loses nothing.
          assert.equal(
            await owner.evaluate(() => {
              const event = new Event('beforeunload', { cancelable: true })
              return window.dispatchEvent(event)
            }),
            true,
          )
          await dialog.evaluate((el) => {
            el.scrollTop = 0
          })
          if (width !== 1920) await snap(owner, 'both-selected')
          await saved(dialog)
          await dialog.waitFor({ state: 'detached' })

          if (width >= 768) await hasColor(owner, navPhoto, color.green)
          if (width === 375) {
            await owner
              .getByRole('button', { name: 'More', exact: true })
              .click()
            await hasColor(
              owner,
              '[role="dialog"] img[data-avatar]',
              color.green,
            )
          }
          if (width !== 1920) await snap(owner, 'top-bar')
          if (width === 375) await owner.keyboard.press('Escape')

          await fixture.verdict('rejected')
          await waitForSent(owner, 'photo')
          await owner
            .getByText('Banner: ' + rejection, { exact: true })
            .waitFor()
          await owner.evaluate(() => {
            window.pictureFrames.length = 0
          })
          const beforeApproval = await owner
            .locator('main .pf-hand > [data-own-look]')
            .boundingBox()
          await fixture.verdict('approved')
          await hasColor(member, photo, color.green)
          const afterApproval = await owner
            .locator('main .pf-hand > [data-own-look]')
            .boundingBox()
          assert.equal(afterApproval.y, beforeApproval.y)
          await withoutPreset(owner)
          assert.equal(
            await owner.evaluate(() =>
              window.pictureFrames.includes('loading'),
            ),
            false,
          )
          await fixture.seed('photo', Array.from(blue))
          await hasColor(member, photo, color.blue)
          await hasColor(owner, photo, color.blue)

          if (guest) {
            // Reverse the order, save, and let a rejection of the second
            // picture leave the first picture's successful change in place.
            dialog = await edit(owner)
            await send(owner, dialog, 'photo', green)
            await send(owner, dialog, 'banner', red, true)
            await hasColor(owner, editBanner, color.red)
            await hasColor(member, banner, color.blue)
            await saved(dialog)
            await dialog.waitFor({ state: 'detached' })
            await fixture.verdict('approved')
            await waitForSent(owner, 'banner')
            await hasColor(member, photo, color.green)

            // A ticket already accepted by Storage survives a reload.
            await owner.reload({ waitUntil: 'commit' })
            await hasColor(owner, banner, color.red)
            await withoutPreset(owner, true)
            dialog = await edit(owner)
            await hasColor(owner, editBanner, color.red)
            await member.reload({ waitUntil: 'commit' })
            await guest.reload({ waitUntil: 'commit' })
            await hasColor(member, banner, color.blue)
            await withoutPreset(member, true)
            assert.equal(await guest.locator(banner + ', ' + photo).count(), 0)
            await fixture.verdict('rejected')
            await hasColor(owner, editBanner, color.blue)
            await dialog
              .getByText('Banner: ' + rejection, { exact: true })
              .waitFor()
            assert.equal(
              await owner
                .getByText('Banner: ' + rejection, { exact: true })
                .count(),
              1,
            )
            await fixture.seed('photo', Array.from(blue))
            await hasColor(owner, editPhoto, color.blue)
            await hasColor(member, photo, color.blue)

            // Closing the editor also leaves the queued picture running.
            await send(owner, dialog, 'photo', red)
            await hasColor(owner, editPhoto, color.red)
            await hasColor(member, photo, color.blue)
            await send(owner, dialog, 'banner', green, true)
            await dialog
              .getByRole('button', { name: 'Close', exact: true })
              .click()
            await dialog.waitFor({ state: 'detached' })
            await fixture.verdict('failed')
            await waitForSent(owner, 'banner')
            dialog = await edit(owner)
            await dialog
              .getByText('Photo: ' + failure, { exact: true })
              .waitFor()
            await hasColor(owner, editPhoto, color.blue)
            await hasColor(member, photo, color.blue)
            await hasColor(owner, editBanner, color.green)
            await fixture.timeout()
            await dialog
              .getByText('Banner: ' + failure, { exact: true })
              .waitFor()
            await hasColor(owner, editBanner, color.blue)
            assert.ok(
              fixture.calls.some(
                (call) => call.action === 'cancel' && call.uid === actors.owner,
              ),
            )

            // A reloaded owner keeps the private copy on screen until
            // the approved object is decoded in the slow browser.
            await send(owner, dialog, 'photo', green)
            await owner.reload({ waitUntil: 'commit' })
            await hasColor(owner, photo, color.green)
            await hasColor(owner, banner, color.blue)
            await hasColor(member, photo, color.blue)
            const visiblePhoto = owner.locator(photo + ':visible')
            const waitingUrl = await visiblePhoto.getAttribute('src')
            await owner.evaluate(() => {
              window.pictureFrames.length = 0
              window.photoFrames.length = 0
            })
            await fixture.verdict('approved')
            await hasColor(member, photo, color.green)
            await owner.waitForFunction(
              ({ selector, waitingUrl }) => {
                const image = document.querySelector(selector)
                return image && image.getAttribute('src') !== waitingUrl
              },
              { selector: photo, waitingUrl },
            )
            await withoutPreset(owner)
            const frames = await owner.evaluate(() => window.photoFrames)
            assert.equal(
              frames.includes('loading'),
              false,
              JSON.stringify(frames.slice(0, 30)),
            )

            dialog = await edit(owner)
            await hasColor(owner, editPhoto, color.green)
            const preset = dialog.getByRole('button', {
              name: 'Plum dusk',
              exact: true,
            })
            declineConfirmation = true
            await preset.press('Enter')
            assert.equal(
              await selected(dialog, 'photo').getAttribute('aria-pressed'),
              'true',
            )
            await preset.press('Enter')
            await selected(dialog, 'photo').waitFor({ state: 'detached' })
            await dialog
              .getByRole('button', {
                name: 'Plum dusk',
                exact: true,
                pressed: true,
              })
              .waitFor()
            await saved(dialog)
            await dialog.waitFor({ state: 'detached' })
            await owner
              .locator('header a[href="/me"] [data-picture-preset="plum-dusk"]')
              .waitFor({ state: 'attached' })
            assert.equal(
              await owner
                .locator('header a[href="/me"] img[data-avatar]')
                .count(),
              0,
            )
            await fixture.seed('photo', Array.from(green))
            dialog = await edit(owner)
            await send(owner, dialog, 'banner', green)
            await hasColor(owner, editBanner, color.green)
            await dialog.getByRole('button', { name: 'Remove banner' }).click()
            await owner.locator(editBanner).waitFor({ state: 'detached' })
            await member.locator(banner).waitFor({ state: 'detached' })
            assert.ok(
              fixture.calls
                .filter((call) => call.action === 'waiting')
                .every((call) => call.uid === actors.owner),
            )
            assert.equal(
              fixture.calls.some(
                (call) => !call.uid && call.action === 'approved',
              ),
              false,
            )

            await fixture.seed('banner', Array.from(blue))
          }
          await open(admin, profilePath)
          await hasColor(admin, banner, color.blue)
          await hasColor(admin, photo, fullFlow ? color.green : color.blue)
          const adminMenu = admin
            .getByRole('main')
            .getByText('Admin', { exact: true })
          await adminMenu.click()
          await admin
            .getByRole('button', { name: 'Take down photo', exact: true })
            .waitFor()
          assert.equal(
            await admin
              .getByRole('button', { name: 'Show photo', exact: true })
              .count(),
            0,
          )
          await snap(admin, 'admin-menu')
          if (fullFlow) {
            await admin
              .getByRole('button', { name: 'Take down photo', exact: true })
              .click()
            await admin.waitForFunction(
              (selector) => !document.querySelector(selector),
              photo,
            )
            await member.waitForFunction(
              (selector) => !document.querySelector(selector),
              photo,
            )
            await fixture.seed('photo', Array.from(green))

            await open(member, inboxPath)
            await member
              .getByRole('heading', { name: 'Access denied' })
              .waitFor()
          }
          const readsBeforeInbox = fixture.calls.filter(
            (call) => call.uid === actors.admin && call.action === 'approved',
          ).length
          await open(admin, inboxPath)
          const report = row(admin, profileReport)
          const reportPhoto = report.getByRole('button', {
            name: 'Show photo',
            exact: true,
          })
          const reportBanner = report.getByRole('button', {
            name: 'Show banner',
            exact: true,
          })
          await reportPhoto.waitFor()
          await reportBanner.waitFor()
          await report
            .getByRole('button', { name: 'Take down banner', exact: true })
            .waitFor()
          assert.equal(
            await report.locator('img[data-avatar], .bg-cover').count(),
            0,
          )
          assert.equal(
            fixture.calls.filter(
              (call) => call.uid === actors.admin && call.action === 'approved',
            ).length,
            readsBeforeInbox,
          )
          assert.equal(
            await report
              .getByRole('link', { name: 'NCMEC CyberTipline' })
              .getAttribute('href'),
            'https://report.cybertip.org/',
          )
          if (width === 375) {
            await report.locator('section').evaluate((section) => {
              const top = window.scrollY + section.getBoundingClientRect().top
              window.scrollTo({
                top: top - innerHeight / 3,
                behavior: 'instant',
              })
            })
          }
          await snap(admin, 'report')
          if (!fullFlow) {
            assert.deepEqual(pageErrors, [])
            console.log(engine.name(), width, theme, 'layout passed')
            continue
          }

          for (const number of [
            'R-ABCD6789',
            'R-ABCD789A',
            'R-ABCD89AB',
            'R-ABCD9ABC',
          ]) {
            assert.equal(await row(admin, number).getByRole('link').count(), 0)
            assert.equal(
              await row(admin, number)
                .getByRole('button', { name: /take down|show/i })
                .count(),
              0,
            )
          }
          await reportPhoto.click()
          await report.locator('img[data-avatar]').waitFor()
          assert.equal(await report.locator('.bg-cover').count(), 0)

          fixture.failTakeDown(true)
          await report
            .getByRole('button', { name: 'Take down banner', exact: true })
            .click()
          await report
            .getByRole('alert')
            .filter({ hasText: 'Could not take down this picture. Try again.' })
            .waitFor()
          assert.equal(await report.getByText(/Action completed/).count(), 0)
          fixture.failTakeDown(false)
          await report
            .getByRole('button', {
              name: 'Child abuse image (banner)',
              exact: true,
            })
            .click()
          await report.getByText(/Action completed/).waitFor()
          assert.ok(
            fixture.calls.some(
              (call) =>
                call.action === 'takedown' &&
                call.args[1] === 'banner' &&
                call.args[3] === true,
            ),
          )
          assert.equal(fixture.reports[0].status, 'new')
          await report.getByRole('button', { name: 'Mark: Acted on' }).click()
          await report.getByText(/Acted on ·/).waitFor()
          assert.equal(fixture.reports[0].status, 'actioned')
          await fixture.seed('banner', Array.from(blue))

          // An inbox link goes to a covered profile even after a hard reload.
          await report
            .getByRole('link', { name: 'Open profile sample' })
            .click()
          await admin.waitForURL('**/u/sample?content-report=ABCDEFGH')
          await admin
            .getByRole('button', { name: 'Show banner', exact: true })
            .waitFor()
          await admin
            .getByRole('button', { name: 'Show photo', exact: true })
            .waitFor()
          assert.equal(await admin.locator(banner + ', ' + photo).count(), 0)
          await admin.reload({ waitUntil: 'commit' })
          await admin
            .getByRole('button', { name: 'Show banner', exact: true })
            .click()
          await hasColor(admin, banner, color.blue)
          assert.equal(await admin.locator(photo).count(), 0)
          await admin
            .getByRole('main')
            .getByText('Admin', { exact: true })
            .click()
          await admin
            .getByRole('button', { name: 'Take down banner', exact: true })
            .click()
          await admin
            .getByRole('button', { name: 'Mark report Acted on' })
            .click()
          await admin.getByText('Report marked Acted on.').waitFor()
          await admin.locator(banner).waitFor({ state: 'detached' })

          await open(admin, inboxPath)
          for (const [id, kind] of [
            ['R-ABCD2345', 'agent'],
            ['R-ABCD3456', 'skill'],
            ['R-ABCD4567', 'council'],
          ]) {
            const item = row(admin, id)
            assert.match(
              await item
                .getByRole('link', { name: /^Open/ })
                .getAttribute('href'),
              new RegExp('^/' + kind + 's/'),
            )
            await item
              .getByRole('button', { name: 'Take down', exact: true })
              .click()
            await item.getByText(/Action completed/).waitFor()
            assert.ok(
              fixture.calls.some(
                (call) =>
                  call.action === 'review' &&
                  call.args[0] === kind &&
                  call.args[2] === 'rejected',
              ),
            )
            assert.ok(
              fixture.calls.some(
                (call) => call.action === 'clear' && call.args[0] === kind,
              ),
            )
            assert.ok(
              fixture.calls.some(
                (call) => call.action === 'unhold' && call.args[0] === kind,
              ),
            )
          }
          assert.equal(
            confirmations.filter((message) =>
              message.startsWith('Was it harmful?'),
            ).length,
            3,
          )
          assert.equal(
            fixture.calls.filter(
              (call) =>
                call.action === 'write' &&
                call.args[0] === 'pulled_items/current',
            ).length,
            3,
          )
          const ownItem = row(admin, 'R-ABCD5678')
          await ownItem
            .getByRole('button', { name: 'Take down', exact: true })
            .click()
          await ownItem
            .getByText('Another admin must review your item.')
            .waitFor()
          assert.equal(
            fixture.calls.some(
              (call) =>
                call.action === 'review' && call.args.includes('admin-agent'),
            ),
            false,
          )
          assert.equal(await ownItem.getByText(/Action completed/).count(), 0)
          assert.deepEqual(pageErrors, [])
          console.log(engine.name(), width, theme, 'passed')
        } finally {
          await Promise.all(pages.map((page) => page.close()))
        }
      }
    }
  } finally {
    await browser.close()
  }
}
