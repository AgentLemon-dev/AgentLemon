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

test('the job runs on a timer, never sweeps on one, and keeps no key afterwards', async () => {
  const flow = await readFile('.github/workflows/account-deletion.yml', 'utf8')
  assert.match(flow, /\*\/15 \* \* \* \*/)
  assert.match(flow, /scripts\/processAccountDeletions\.ts/)
  // The first sweep is the one-time cleanup, which needs the owner's OK.
  assert.doesNotMatch(flow, /cron: '[^']*3 \* \* \*'/)
  assert.match(flow, /SWEEP: \$\{\{ github\.event_name == 'workflow_dispatch'/)
  assert.match(flow, /rm -f "\$RUNNER_TEMP\/sa\.json"/)
  assert.match(flow, /if: always\(\)/)
  // Runs the Worker starts are dispatches, and must rebuild the catalog too.
  assert.match(flow, /'schedule' \|\| !inputs\.dry_run\)/)
})

test('a failed run raises an alarm, and a missing key counts as a failure', async () => {
  const flow = await readFile('.github/workflows/account-deletion.yml', 'utf8')
  assert.match(flow, /issues: write/)
  assert.match(flow, /if: failure\(\) \|\| cancelled\(\)/)
  assert.match(flow, /--assignee aarmenia10/)
  assert.match(flow, /if \[ -z "\$open" \]/)
  assert.match(flow, /FIREBASE_SERVICE_ACCOUNT is not set[^\n]*\n\s*exit 1/)
})

test('the erasing code never logs an error message', async () => {
  for (const file of [
    'scripts/accountErasure.ts',
    'scripts/processAccountDeletions.ts',
  ]) {
    const source = await readFile(file, 'utf8')
    assert.doesNotMatch(source, /\.message/, file)
  }
})

test('the delete page tells people an active chat ban is kept', async () => {
  const page = await readFile(
    'src/components/settings/DeleteAccount.tsx',
    'utf8',
  )
  assert.match(
    page.replace(/\s+/g, ' '),
    /active chat ban is kept as a scrambled copy of your email/,
  )
})
