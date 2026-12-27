// Finishes account deletions that people asked for in Settings
// (docs/ACCOUNT_DELETION.md). Scheduled in .github/workflows/account-deletion.yml.
// A request is the document `account_deletions/<uid>`. It is removed only after
// every step worked, so a failed run retries on the next one.
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { Firestore } from 'firebase-admin/firestore'
import type { Auth } from 'firebase-admin/auth'
import { eraseAccount, type Report } from './accountErasure'
import { purgeDeleted } from './purgeDeleted'

export const MAX_PER_RUN = 10

export async function processDeletions(
  db: Firestore,
  auth: Auth,
  options: {
    dryRun?: boolean
    sweep?: boolean
    log?: (line: string) => void
  } = {},
): Promise<{ finished: number; failed: number; report: Report }> {
  const log = options.log ?? (() => {})
  const total: Report = {}
  let finished = 0
  let failed = 0
  const queue = await db
    .collection('account_deletions')
    .limit(MAX_PER_RUN)
    .get()
  for (const request of queue.docs) {
    const { report, problems } = await eraseAccount(db, auth, request.id, {
      dryRun: options.dryRun,
      log,
    })
    for (const [what, n] of Object.entries(report))
      total[what] = (total[what] ?? 0) + n
    if (problems.length > 0) {
      failed += 1
      log(
        `An account could not be fully erased (${problems.length} problems); will retry.`,
      )
      continue
    }
    if (!options.dryRun) await request.ref.delete()
    finished += 1
  }
  if (options.sweep) {
    // Leftovers of single deletions (old versions, hidden comment text).
    const swept = await purgeDeleted(db, {
      apply: options.dryRun !== true,
      log,
    })
    for (const [what, n] of Object.entries(swept)) total[`sweep: ${what}`] = n
  }
  return { finished, failed, report: total }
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
      `failed=${result.failed}\nfinished=${result.finished}\n`,
    )
  if (result.failed > 0) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
