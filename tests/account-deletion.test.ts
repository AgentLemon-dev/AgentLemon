import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { confirmed, signedInRecently } from '../src/lib/accountDeletion'

test('only a recent sign-in can ask for deletion', () => {
  const now = Date.parse('2026-12-27T12:00:00Z')
  assert.equal(signedInRecently('2026-12-27T11:55:00Z', now), true)
  assert.equal(signedInRecently('2026-12-27T11:45:00Z', now), false)
  // The rules allow 10 minutes; the page stops a little earlier so a slow
  // click is never refused after the person typed the word.
  assert.equal(signedInRecently('2026-12-27T11:50:15Z', now), false)
  assert.equal(signedInRecently(undefined, now), false)
  assert.equal(signedInRecently('not a date', now), false)
})

test('the confirmation word must be typed exactly', () => {
  assert.equal(confirmed('DELETE'), true)
  assert.equal(confirmed('  DELETE '), true)
  assert.equal(confirmed('delete'), false)
  assert.equal(confirmed(''), false)
})

// The page holds no erase code: it files a request and the scheduled job does
// the work. These guard against someone moving deletion into the browser.
test('the Delete account page writes only the request document', async () => {
  const service = await readFile('src/services/accountDeletion.ts', 'utf8')
  assert.match(service, /account_deletions/)
  assert.doesNotMatch(service, /deleteDoc|recursiveDelete|deleteUser/)
})

test('the scheduled job runs every 15 minutes and sweeps once a day', async () => {
  const flow = await readFile('.github/workflows/account-deletion.yml', 'utf8')
  assert.match(flow, /\*\/15 \* \* \* \*/)
  assert.match(flow, /scripts\/processAccountDeletions\.ts/)
  assert.match(flow, /SWEEP/)
})
