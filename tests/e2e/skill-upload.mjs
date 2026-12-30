// Run with the Auth and Firestore emulators and a Vite emulator preview.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'

test('a rejected skill folder is recoverable and a late drop cannot replace a newer one', async (t) => {
  const email = `upload-audit-${Date.now()}@example.test`
  const password = 'a-practice-password'
  const account = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    },
  )
  assert.ok(account.ok)
  const { localId } = await account.json()

  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.addInitScript((uid) => {
    localStorage.setItem(
      'agentlemon.profile.' + uid,
      JSON.stringify({ welcomed: true }),
    )
  }, localId)
  const failures = []
  page.on('pageerror', (error) => failures.push(error.message))
  await page.goto(preview + '/skills/new')
  const auth = page.getByRole('dialog', { name: 'Sign in to AgentLemon' })
  await auth.getByLabel('Email', { exact: true }).fill(email)
  await auth.getByLabel('Password', { exact: true }).fill(password)
  await auth.getByRole('checkbox', { name: /13 or older/ }).check()
  await auth.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('button', { name: 'Upload files', exact: true }).click()
  const dropZone = page
    .getByText('Drop your skill folder here', { exact: true })
    .locator('..')

  async function drop(name, delay = 0) {
    await dropZone.evaluate(
      (zone, { name, delay }) => {
        const transfer = new DataTransfer()
        const entry = {
          fullPath: '/' + (name || 'inaccessible-folder'),
          isFile: !!name,
          isDirectory: !name,
          createReader() {
            return {
              readEntries(_resolve, reject) {
                reject(new Error('Folder access lost'))
              },
            }
          },
          file(resolve) {
            setTimeout(() => {
              resolve(new File(['# Practice reference'], name))
              if (delay) zone.dataset.olderFinished = 'true'
            }, delay)
          },
        }
        Object.defineProperty(transfer, 'items', {
          value: [{ kind: 'file', webkitGetAsEntry: () => entry }],
        })
        zone.dispatchEvent(
          new DragEvent('drop', {
            dataTransfer: transfer,
            bubbles: true,
            cancelable: true,
          }),
        )
      },
      { name, delay },
    )
  }

  await drop(null)
  const error = page.getByText(
    'Could not read the selected files. Try choosing them again.',
  )
  await error.waitFor()
  await drop('older.md', 750)
  await drop('latest.md')
  const files = page.getByRole('list', { name: 'Files in this skill' })
  await files
    .getByRole('code')
    .filter({ hasText: /^latest\.md$/ })
    .waitFor()
  await page.locator('[data-older-finished=true]').waitFor()
  await error.waitFor({ state: 'hidden' })
  assert.equal(
    await files
      .getByRole('code')
      .filter({ hasText: /^older\.md$/ })
      .count(),
    0,
  )
  assert.deepEqual(failures, [])
})
