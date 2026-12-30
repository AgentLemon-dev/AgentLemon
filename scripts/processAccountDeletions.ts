// Finishes account deletions that people asked for in Settings
// (docs/ACCOUNT_DELETION.md). Scheduled in .github/workflows/account-deletion.yml.
// A request is the document `account_deletions/<uid>`.
//
// Two passes, because a sign-in token stays valid for up to an hour after the
// account is disabled and could still write to the database:
//   1. Check, disable the sign-in, erase everything, mark the request
//      `erased_at`. The request stays.
//   2. At least 65 minutes later, erase again (catching anything written in
//      that hour), delete the sign-in, remove the request.
// An erased account's id is kept in `deleted_accounts/<uid>`, an empty
// document, so a restored backup can have it erased again.
// A request that fails is marked `failed_at` and tried again after an hour,
// so a stuck one never blocks the others.
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import type { Auth } from 'firebase-admin/auth'
import { eraseAccount, errorCode, type Report } from './accountErasure'
import { purgeDeleted } from './purgeDeleted'

export const MAX_PER_RUN = 10
export const SECOND_PASS_AFTER_MS = 65 * 60 * 1000
export const RETRY_AFTER_MS = 60 * 60 * 1000

const ms = (value: unknown): number | null =>
  value && typeof (value as { toMillis?: unknown }).toMillis === 'function'
    ? (value as { toMillis(): number }).toMillis()
    : null

export async function processDeletions(
  db: Firestore,
  auth: Auth,
  options: {
    dryRun?: boolean
    sweep?: boolean
    now?: () => number
    log?: (line: string) => void
  } = {},
): Promise<{
  finished: number
  failed: number
  erased: number
  report: Report
}> {
  const log = options.log ?? (() => {})
  const now = (options.now ?? Date.now)()
  const total: Report = {}
  let finished = 0
  let failed = 0
  let erased = 0
  let attempted = 0
  const queue = await db
    .collection('account_deletions')
    .orderBy('requested_at')
    .limit(200)
    .get()
  for (const request of queue.docs) {
    if (attempted >= MAX_PER_RUN) break
    if (request.get('refused') === true) continue
    const erasedAt = ms(request.get('erased_at'))
    const failedAt = ms(request.get('failed_at'))
    if (erasedAt !== null && now - erasedAt < SECOND_PASS_AFTER_MS) continue
    if (failedAt !== null && now - failedAt < RETRY_AFTER_MS) continue
    // A frozen account cannot erase itself (docs/ACCOUNT_FREEZE.md): the
    // request waits, untouched, until an admin unfreezes the account.
    // An account already on the deleted list was erased once: a restored backup
    // can bring back an old freeze, which must not hold up erasing it again.
    const listed = db.doc(`deleted_accounts/${request.id}`)
    if (
      (await db.doc(`frozen_accounts/${request.id}`).get()).exists &&
      !(await listed.get()).exists
    ) {
      log('A request is waiting because the account is frozen.')
      continue
    }
    attempted += 1
    try {
      const { report, problems, refused } = await eraseAccount(
        db,
        auth,
        request.id,
        { dryRun: options.dryRun, final: erasedAt !== null, log },
      )
      for (const [what, n] of Object.entries(report))
        total[what] = (total[what] ?? 0) + n
      if (refused) {
        if (!options.dryRun) await request.ref.update({ refused: true })
        continue
      }
      if (problems.length > 0) {
        failed += 1
        log(`A request could not be completed: ${problems.join('; ')}`)
        if (!options.dryRun)
          await request.ref.update({ failed_at: FieldValue.serverTimestamp() })
        continue
      }
      if (options.dryRun) continue
      // The id and nothing else (owner decision, README section 4). Written
      // before the request moves on, so a failed write is retried.
      await listed.set({})
      if (erasedAt === null) {
        erased += 1
        await request.ref.update({
          erased_at: FieldValue.serverTimestamp(),
          failed_at: FieldValue.delete(),
        })
      } else {
        finished += 1
        await request.ref.delete()
      }
    } catch (error) {
      failed += 1
      log(`A request threw: ${errorCode(error)}`)
    }
  }
  if (options.sweep) {
    // Leftovers of single deletions (old versions, hidden comment text).
    const swept = await purgeDeleted(db, {
      apply: options.dryRun !== true,
      log,
    })
    for (const [what, n] of Object.entries(swept)) total[`sweep: ${what}`] = n
  }
  return { finished, failed, erased, report: total }
}

async function main() {
  const { applicationDefault, initializeApp } =
    await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const { getAuth } = await import('firebase-admin/auth')
  const projectId = process.env.GOOGLE_CLOUD_PROJECT ?? 'agentforge-b10db'
  const app = initializeApp({
    credential: process.env.FIRESTORE_EMULATOR_HOST
      ? undefined
      : applicationDefault(),
    projectId,
  })
  const result = await processDeletions(getFirestore(app), getAuth(app), {
    dryRun: process.env.DRY_RUN === 'true',
    sweep: process.env.SWEEP === 'true',
    log: console.log,
  })
  console.log(JSON.stringify(result))
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `failed=${result.failed}\nfinished=${result.finished + result.erased}\n`,
    )
  if (result.failed > 0) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
