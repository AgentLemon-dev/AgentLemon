// Run with Vite in emulator mode. Firebase rules are checked separately in
// tests/pictures.emulator.ts, including a non-owner's direct Storage read.
import { chromium, webkit } from '../../logs/node_modules/playwright/index.mjs'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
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
const editBanner = '[role="dialog"] [data-own-look] > .bg-cover'
const editPhoto = '[role="dialog"] img[data-avatar]'
const color = {
  blue: [22, 95, 179],
  red: [197, 44, 46],
  green: [38, 151, 76],
}
const rejection = "This picture can't be used. Try a different one."
const failure = "We couldn't check this picture. Try uploading it again."
const busy =
  'One picture can be checked at a time. Try again when this one finishes.'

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

async function send(page, dialog, kind, jpeg) {
  await choose(dialog, kind, jpeg)
  await dialog.getByRole('slider', { name: 'Zoom' }).press('ArrowRight')
  await dialog.getByLabel('Horizontal').press('ArrowLeft')
  if (kind === 'banner') {
    const frame = await dialog.getByLabel('Computer banner crop').boundingBox()
    assert.ok(Math.abs(frame.width / frame.height - 77 / 17.625) < 0.02)
  }
  await dialog.getByRole('button', { name: 'Send ' + kind }).click()
  await dialog.getByText(busy, { exact: true }).waitFor()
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
        const fullFlow = width === 375 && theme === 'light'
        const fixture = pictureFixture()
        const pages = []
        const pageErrors = []
        const confirmations = []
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
            await dialog.accept()
          })
          await fixture.prepare(page, actor, theme)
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
          await choose(dialog, 'photo', green)
          await dialog.locator('#picture-upload-wait:focus').waitFor()
          assert.equal(
            await dialog.getByRole('button', { name: 'Send photo' }).count(),
            0,
          )
          await dialog.getByText(busy, { exact: true }).waitFor()
          await dialog
            .getByText('Only you can see the new picture while it waits.')
            .waitFor()
          await dialog.evaluate((element) => {
            element.scrollTop = 0
          })
          await snap(owner, 'edit')

          if (guest) {
            // Both surfaces recover the same waiting file in a new document.
            await owner.reload({ waitUntil: 'commit' })
            await hasColor(owner, banner, color.red)
            dialog = await edit(owner)
            await hasColor(owner, editBanner, color.red)
            await member.reload({ waitUntil: 'commit' })
            await guest.reload({ waitUntil: 'commit' })
            await hasColor(member, banner, color.blue)
            if (guest)
              assert.equal(
                await guest.locator(banner + ', ' + photo).count(),
                0,
              )

            await fixture.verdict('rejected')
            await hasColor(owner, editBanner, color.blue)
            await dialog.getByText(rejection, { exact: true }).waitFor()
            assert.equal(
              await owner.getByText(rejection, { exact: true }).count(),
              1,
            )
            await hasColor(member, banner, color.blue)

            await send(owner, dialog, 'photo', red)
            await hasColor(owner, editPhoto, color.red)
            await hasColor(member, photo, color.blue)
            await fixture.verdict('failed')
            await dialog.getByText(failure, { exact: true }).waitFor()
            await hasColor(owner, editPhoto, color.blue)
            await hasColor(member, photo, color.blue)

            await send(owner, dialog, 'banner', green)
            await hasColor(owner, editBanner, color.green)
            await fixture.timeout()
            await dialog.getByText(failure, { exact: true }).waitFor()
            await hasColor(owner, editBanner, color.blue)
            assert.ok(
              fixture.calls.some(
                (call) => call.action === 'cancel' && call.uid === actors.owner,
              ),
            )
            await dialog
              .getByText(busy, { exact: true })
              .waitFor({ state: 'hidden' })

            await send(owner, dialog, 'photo', green)
            await hasColor(owner, editPhoto, color.green)
            await hasColor(member, photo, color.blue)
            await fixture.verdict('approved')
            await hasColor(member, photo, color.green)
            await hasColor(owner, editPhoto, color.green)
            await send(owner, dialog, 'banner', green)
            await hasColor(owner, editBanner, color.green)
            await dialog.getByRole('button', { name: 'Remove banner' }).click()
            await owner.locator(editBanner).waitFor({ state: 'detached' })
            await member.locator(banner).waitFor({ state: 'detached' })
            await dialog
              .getByText(busy, { exact: true })
              .waitFor({ state: 'hidden' })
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
