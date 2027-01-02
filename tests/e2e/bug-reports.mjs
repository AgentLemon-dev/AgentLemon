// Run against fresh Auth and Firestore emulators and an emulator preview.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'

test('desktop bug reports load on demand, reopen, and explain a full guest quota', async (t) => {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reportRequests = []
  page.on('request', (request) => {
    if (/BugReportForm-|BugReportPage-|bugReports-/i.test(request.url()))
      reportRequests.push(request.url())
  })
  await page.goto(preview + '/', { waitUntil: 'networkidle' })
  const menuButton = page.getByRole('button', {
    name: 'Report content or a bug',
  })
  const open = page.getByRole('menuitem', { name: 'Report a bug' })
  await menuButton.waitFor()
  assert.deepEqual(reportRequests, [])
  const dialog = page.getByRole('dialog', { name: 'Report a bug' })
  const description = dialog.getByLabel(/What happened/)
  const submit = dialog.getByRole('button', { name: 'Send bug report' })

  for (let run = 1; run <= 3; run++) {
    await menuButton.click()
    await open.click()
    await description.waitFor()
    assert.equal(await description.inputValue(), '')
    await description.fill(`Practice bug report number ${run}`)
    await submit.click()
    await dialog.getByText('Your bug report has been sent.').waitFor()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await dialog.waitFor({ state: 'hidden' })
  }

  await menuButton.click()
  await open.click()
  await description.fill(
    'This draft should stay after the shared limit is reached.',
  )
  // The footer menu around the link must not take the form's arrow keys.
  await description.press('End')
  await description.press('Home')
  assert.equal(await description.evaluate((box) => box.selectionStart), 0)
  await submit.click()
  const error = dialog.getByRole('alert')
  await error.waitFor()
  assert.match(await error.innerText(), /Sign in to send yours now/)
  assert.match(await description.inputValue(), /This draft should stay/)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  // Focus returns just after the form closes, so wait for it.
  await page.waitForFunction(
    (button) => button === document.activeElement,
    await menuButton.elementHandle(),
  )
})
