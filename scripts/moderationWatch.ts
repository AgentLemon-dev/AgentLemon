// Report watcher (docs/SAFETY_REVIEW.md). Runs on a schedule with Admin SDK
// credentials. When a public, approved item has 3 or more reports from
// different accounts, it sets the item back to `pending` (the exporter only
// publishes approved items), writes the export marker so the next export
// notices, and records a hold for the admin queue. It never approves anything.
import { randomUUID } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore'
import { pendingChanges } from './catalogChanges.ts'
import { hidePulledCopies } from './pulledCopies.ts'

export const HOLD_THRESHOLD = 3
const SOURCES = {
  agents: 'agent',
  skills: 'skill',
  councils: 'council',
} as const
type Collection = keyof typeof SOURCES

/** A report doc id is the reporter's uid, so the count is distinct accounts. */
export function shouldHold(item: {
  visibility?: unknown
  review_status?: unknown
  reportCount: number
}): boolean {
  return (
    item.visibility === 'public' &&
    item.review_status === 'approved' &&
    item.reportCount >= HOLD_THRESHOLD
  )
}

export function holdId(kind: string, id: string): string {
  return `${kind}_${id}`
}

/** Catalog sources that hold items. Likes and comments wait for the hourly run. */
const ITEM_SOURCES = [
  'agents',
  'agent_versions',
  'skills',
  'skill_versions',
  'councils',
  'council_versions',
  'featured',
] as const
/** An older marker means the export itself is failing: leave it to the hourly run. */
export const FRESH_CHANGE_MS = 30 * 60 * 1000

/**
 * True when an item was approved, edited or taken down and the catalog has not
 * caught up, so a rebuild should start now instead of within the hour.
 */
export async function itemsChanged(
  db: Firestore,
  now = Date.now(),
): Promise<boolean> {
  const pending = await Promise.all(
    ITEM_SOURCES.map((source) => pendingChanges(db, source)),
  )
  return pending
    .flat()
    .some((marker) => now - marker.seconds * 1000 < FRESH_CHANGE_MS)
}

export async function runWatch(db: Firestore): Promise<number> {
  const stateRef = db.doc('moderation_state/reports_watch')
  const cursor: Timestamp =
    (await stateRef.get()).get('cursor') ?? Timestamp.fromMillis(0)
  const fresh = await db
    .collectionGroup('reports')
    .where('updated_at', '>', cursor)
    .orderBy('updated_at')
    .limit(500)
    .get()

  const parents = new Map<string, FirebaseFirestore.DocumentReference>()
  let newest = cursor
  for (const report of fresh.docs) {
    const parent = report.ref.parent.parent
    const at = report.get('updated_at') as Timestamp | undefined
    if (at && at.toMillis() > newest.toMillis()) newest = at
    if (parent && parent.parent.id in SOURCES) parents.set(parent.path, parent)
  }

  let held = 0
  for (const ref of parents.values()) {
    const collection = ref.parent.id as Collection
    const item = await ref.get()
    if (!item.exists) continue
    const count = (await ref.collection('reports').count().get()).data().count
    if (
      !shouldHold({
        visibility: item.get('visibility'),
        review_status: item.get('review_status'),
        reportCount: count,
      })
    )
      continue
    const reasons: Record<string, number> = {}
    const reports = await ref.collection('reports').limit(50).get()
    for (const report of reports.docs) {
      const reason = String(report.get('reason') ?? 'other')
      reasons[reason] = (reasons[reason] ?? 0) + 1
    }
    const batch = db.batch()
    batch.update(ref, { review_status: 'pending' })
    batch.set(db.doc(`export_sources/${collection}/changes/${ref.id}`), {
      revision: randomUUID(),
    })
    batch.set(
      db.doc(`moderation_holds/${holdId(SOURCES[collection], ref.id)}`),
      {
        kind: SOURCES[collection],
        item_id: ref.id,
        owner_uid: item.get('owner_uid') ?? null,
        report_count: count,
        reasons,
        held_at: FieldValue.serverTimestamp(),
      },
    )
    await batch.commit()
    held += 1
    console.log(`Held ${SOURCES[collection]} ${ref.id}: ${count} reports`)
  }

  if (newest.toMillis() > cursor.toMillis())
    await stateRef.set({ cursor: newest })
  return held
}

async function main() {
  const { applicationDefault, initializeApp } =
    await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const projectId = process.env.GOOGLE_CLOUD_PROJECT
  if (!projectId) throw new Error('GOOGLE_CLOUD_PROJECT is not set')
  const app = initializeApp({ credential: applicationDefault(), projectId })
  const db = getFirestore(app)
  const held = await runWatch(db)
  console.log(`Report watch finished: ${held} newly held`)
  const copies = await hidePulledCopies(db).catch((error) => {
    console.error(error.code ?? error.name)
    return { hidden: 0, published: 0, failed: 1 }
  })
  // Counts only: the log is public.
  console.log(`Pulled items: ${copies.hidden} shared copies made private`)
  const changed = await itemsChanged(db).catch(() => false)
  if (changed) console.log('Items changed since the last export: rebuilding')
  // A non-zero `held` also rebuilds the catalog.
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `held=${held + copies.published + (changed ? 1 : 0)}\n`,
    )
  if (copies.failed > 0) {
    console.log(`::warning::${copies.failed} pulled copies not handled yet`)
    // Failing the step would skip the catalog rebuild that other hides need.
    if (held + copies.published === 0) process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
