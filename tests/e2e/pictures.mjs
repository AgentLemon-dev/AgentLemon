// Run with Vite in emulator mode. Replace the service boundary only.
import { chromium, webkit } from '../../logs/node_modules/playwright/index.mjs'
import assert from 'node:assert/strict'
const mock = `
const records={'config/pictures':{enabled:false}}
const listeners=new Map()
window.put=(path,data)=>{
 records[path]=data
 listeners.get(path)?.forEach(cb=>cb(data))
}
export function watch(path,cb){
 if(!listeners.has(path))listeners.set(path,new Set())
 listeners.get(path).add(cb)
 cb(records[path]??{missing:true})
 return ()=>listeners.get(path).delete(cb)
}
export function sendPicture(uid,kind,blob){
 window.sent=blob
 window.put('picture_jobs/sample',{kind,state:'pending'})
}
export function removePicture(uid,kind){window.put('picture_images/sample_'+kind,{missing:true})}
export function loadPicture(){return Promise.resolve(window.sent)}
`
for (const engine of process.argv.includes('--chromium')
  ? [chromium]
  : [chromium, webkit]) {
  const browser = await engine.launch(
    engine === chromium && process.env.CHROMIUM
      ? { executablePath: process.env.CHROMIUM }
      : {},
  )
  try {
    for (const width of [375, 1440])
      for (const theme of ['light', 'dark']) {
        const page = await browser.newPage({
          viewport: { width, height: 900 },
          hasTouch: width === 375,
        })
        page.setDefaultTimeout(10000)
        page.on('pageerror', (e) => console.error(e.message))
        await page.route(/^https?:/, (route) => {
          const url = new URL(route.request().url())
          if (url.hostname !== '127.0.0.1') return route.abort()
          if (url.pathname === '/src/main.tsx')
            return route.fulfill({
              contentType: 'application/javascript',
              body: "import '/tests/e2e/pictureFixture.tsx'",
            })
          if (url.pathname === '/src/services/pictures.ts')
            return route.fulfill({
              contentType: 'application/javascript',
              body: mock,
            })
          return route.continue()
        })
        await page.addInitScript(
          (t) => localStorage.setItem('agentlemon.theme', t),
          theme === 'light' ? 't6' : 't5',
        )
        await page.addInitScript(() =>
          document.addEventListener(
            'error',
            (e) => {
              if (e.target instanceof HTMLImageElement)
                console.log('picture decode failed')
            },
            true,
          ),
        )
        page.on('console', (m) => {
          if (m.text() === 'picture decode failed') console.log(m.text())
        })
        await page.goto('http://127.0.0.1:5173/')
        await page.waitForFunction(() => !!window.put)
        assert.equal(await page.locator('input[type=file]').count(), 0)
        await page.evaluate(() =>
          window.put('config/pictures', { enabled: true }),
        )
        const jpeg = await page.evaluate(() => {
          const canvas = document.createElement('canvas')
          canvas.width = 1800
          canvas.height = 900
          const c = canvas.getContext('2d')
          c.fillStyle = '#203d64'
          c.fillRect(0, 0, 1800, 900)
          for (let i = 0; i < 7; i++) {
            c.fillStyle = ['#ffc947', '#ff7c67', '#70d5c5'][i % 3]
            c.beginPath()
            c.arc(
              120 + i * 260,
              450 + Math.sin(i * 1.3) * 170,
              165,
              0,
              2 * Math.PI,
            )
            c.fill()
          }
          return canvas.toDataURL('image/jpeg').split(',')[1]
        })
        const raw = Buffer.from(jpeg, 'base64')
        // EXIF GPS directory with a synthetic north latitude.
        const exif = Buffer.from(
          '45786966000049492a0008000000010025880400010000001a00000000000000020001000200020000004e00000002000500030000003800000000000000010000000100000002000000010000000300000001000000',
          'hex',
        )
        const input = Buffer.concat([
          raw.subarray(0, 2),
          Buffer.from([255, 225, 0, exif.length + 2]),
          exif,
          raw.subarray(2),
        ])
        const snap = async (stage) =>
          page.screenshot({
            path: `docs/verification/profile-pictures/${engine.name()}-${width}-${theme}-${stage}.png`,
          })
        const dialog = page.getByRole('dialog')
        for (const kind of ['banner', 'photo']) {
          const choose = () =>
            page.getByLabel('Upload ' + kind).setInputFiles({
              name: 'shapes.jpg',
              mimeType: 'image/jpeg',
              buffer: input,
            })
          await choose()
          const zoom = page.getByRole('slider', { name: 'Zoom' })
          await zoom.press('ArrowRight')
          await page.getByLabel('Horizontal').press('ArrowLeft')
          const crop = page.getByLabel('Crop ' + kind)
          await crop.scrollIntoViewIfNeeded()
          await crop.evaluate((c) =>
            c.parentElement.scrollIntoView({ block: 'center' }),
          )
          await snap(kind)
          const send = async () => {
            await page.getByRole('button', { name: 'Send ' + kind }).click()
            await dialog.getByText('Checking your picture').waitFor()
            const [w, h, size, metadata] = await page.evaluate(async () => {
              const img = await createImageBitmap(window.sent)
              return [
                img.width,
                img.height,
                window.sent.size,
                (await window.sent.text()).includes('Exif'),
              ]
            })
            assert.deepEqual(
              [w, h],
              kind === 'banner' ? [1600, 500] : [512, 512],
            )
            assert.ok(
              !metadata && size <= (kind === 'banner' ? 500000 : 200000),
            )
          }
          if (kind === 'banner') {
            await send()
            await page.evaluate(() =>
              window.put('picture_jobs/sample', {
                kind: 'banner',
                state: 'rejected',
              }),
            )
            await dialog
              .getByText("This picture can't be used. Try a different one.")
              .waitFor()
            await dialog
              .getByText("This picture can't be used. Try a different one.")
              .evaluate((el) => el.scrollIntoView({ block: 'center' }))
            await snap('rejected')
            await choose()
            await zoom.press('ArrowRight')
          }
          await send()
          await page.evaluate((k) => {
            window.put('picture_jobs/sample', { kind: k, state: 'approved' })
            window.put('picture_images/sample_' + k, { id: k, hash: k })
          }, kind)
          await dialog.getByText('Remove ' + kind).waitFor()
        }
        await page.getByLabel('Close', { exact: true }).click()
        await dialog.waitFor({ state: 'detached' })
        await page.locator('img[data-avatar]:visible').waitFor()
        await page
          .locator('img[data-avatar]:visible')
          .evaluate((img) => img.decode())
        await snap('profile')
        await page.evaluate(() =>
          window.put('admins/sample', { role: 'admin' }),
        )
        await page.getByText('Show photo').waitFor()
        assert.equal(await page.locator('img[data-avatar]').count(), 0)
        await page.getByText('Show photo').click()
        await dialog.waitFor({ state: 'detached' })
        await page.locator('img[data-avatar]:visible').waitFor()
        await page.evaluate(() =>
          window.put('picture_bans/photo', { locked: false }),
        )
        await page
          .locator('img[data-avatar]')
          .first()
          .waitFor({ state: 'detached' })
        await page.getByText('Edit profile').click()
        for (const k of ['banner', 'photo'])
          await page.getByText('Remove ' + k).click()
        await page
          .locator('img[data-avatar]')
          .first()
          .waitFor({ state: 'detached' })
        await page.close()
        console.log(engine.name(), width, theme, 'passed')
      }
  } finally {
    await browser.close()
  }
}
