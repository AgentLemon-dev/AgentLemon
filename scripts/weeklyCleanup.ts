// The weekly, unattended run of the leftover sweep (purgeDeleted.ts). It
// counts first and deletes nothing when the count is unusually high, so a fault
// that makes real records look like leftovers waits for a person.
// Scheduled in .github/workflows/weekly-cleanup.yml.
//
// The repository is public and so are its job logs: counts and error codes only.
import { pathToFileURL } from 'node:url'
import { type Firestore } from 'firebase-admin/firestore'
import { errorCode, type Report } from './accountErasure'
import { purgeDeleted } from './purgeDeleted'
import { retireGoneAddresses } from './retireAddresses'

// The first cleanup ever (2026-12-30) found 16 in total, 3 of them deleted
// items with records still under them.
export const MAX_LEFTOVERS = 100
// Each of these removes everything under one deleted item, however much that is.
export const MAX_DELETED_ITEMS = 20

export async function weeklyCleanup(
  db: Firestore,
  options: { dryRun?: boolean; log?: (line: string) => void } = {},
): Promise<{ found: Report; stopped: boolean }> {
  const log = options.log ?? (() => {})
  // Before anything is cleared away, and even when the cleanup then stops:
  // this only adds records.
  await retireGoneAddresses(db, { apply: !options.dryRun, log })
  const found = await purgeDeleted(db, { apply: false, log })
  const entries = Object.entries(found)
  const total = entries.reduce((sum, [, n]) => sum + n, 0)
  const items = entries
    .filter(([what]) => what.endsWith('subcollections of deleted items'))
    .reduce((sum, [, n]) => sum + n, 0)
  if (total > MAX_LEFTOVERS || items > MAX_DELETED_ITEMS) {
    log(
      `Stopped: ${total} leftovers, ${items} of them deleted items. The limits are ${MAX_LEFTOVERS} and ${MAX_DELETED_ITEMS}. Nothing was deleted.`,
    )
    return { found, stopped: true }
  }
  if (!options.dryRun && total > 0) await purgeDeleted(db, { apply: true, log })
  return { found, stopped: false }
}

async function main() {
  const { applicationDefault, initializeApp } =
    await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const projectId = process.env.GOOGLE_CLOUD_PROJECT ?? 'agentforge-b10db'
  const app = initializeApp({
    credential: process.env.FIRESTORE_EMULATOR_HOST
      ? undefined
      : applicationDefault(),
    projectId,
  })
  try {
    const { stopped } = await weeklyCleanup(getFirestore(app), {
      dryRun: process.env.DRY_RUN === 'true',
      log: console.log,
    })
    if (stopped) process.exitCode = 1
  } catch (error) {
    // Never the message: it can name a record.
    console.log(`The cleanup threw: ${errorCode(error)}`)
    process.exitCode = 1
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
