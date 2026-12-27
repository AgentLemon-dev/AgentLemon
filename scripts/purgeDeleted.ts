// Cleans up what earlier deletions left behind (docs/ACCOUNT_DELETION.md).
// Until now, deleting an item removed only the item. Its old versions, its
// votes, comments and reports, and its review notes stayed in the database,
// and a deleted comment kept its text. This finds those leftovers.
//
// Safe by default: it only counts unless it is given --apply. Nothing in the
// repository runs it with --apply; a person starts it by hand after reading
// the dry-run counts. Running it twice is harmless.
import { pathToFileURL } from 'node:url'
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { ITEM_COLLECTIONS, VERSIONS, type Report } from './accountErasure'

const KIND = { agents: 'agent', skills: 'skill', councils: 'council' } as const

export async function purgeDeleted(
  db: Firestore,
  options: { apply: boolean; log?: (line: string) => void } = { apply: false },
): Promise<Report> {
  const log = options.log ?? (() => {})
  const report: Report = {}
  const bump = (what: string) => {
    report[what] = (report[what] ?? 0) + 1
  }

  // Which items still exist, and who owns them.
  const owners = new Map<string, string | undefined>()
  for (const collection of ITEM_COLLECTIONS) {
    for (const ref of await db.collection(collection).listDocuments()) {
      const snap = await ref.get()
      if (snap.exists)
        owners.set(`${collection}/${ref.id}`, snap.get('owner_uid'))
      else {
        // A ghost: no document, but comments, votes or reports still hang under it.
        bump(`${collection} subcollections of deleted items`)
        if (options.apply) await db.recursiveDelete(ref)
      }
    }
  }

  // Old version snapshots of an item that is gone, or that someone else now owns.
  for (const collection of ITEM_COLLECTIONS) {
    for (const ref of await db
      .collection(VERSIONS[collection])
      .listDocuments()) {
      const itemId = ref.id.slice(0, ref.id.lastIndexOf('@'))
      const live = owners.get(`${collection}/${itemId}`)
      const snap = await ref.get()
      if (!snap.exists) continue
      if (live !== undefined && live === snap.get('owner_uid')) continue
      if (owners.has(`${collection}/${itemId}`) && live === undefined) continue
      bump(VERSIONS[collection])
      if (options.apply) await ref.delete()
    }
  }

  // Review notes, requests and holds for items that no longer exist.
  for (const name of [
    'safety_reviews',
    'review_requests',
    'moderation_holds',
  ]) {
    for (const ref of await db.collection(name).listDocuments()) {
      const [kind, ...rest] = ref.id.split('_')
      const collection = ITEM_COLLECTIONS.find((c) => KIND[c] === kind)
      if (!collection || owners.has(`${collection}/${rest.join('_')}`)) continue
      bump(name)
      if (options.apply) await ref.delete()
    }
  }

  // Search names made from the text of items that are gone.
  for (const collection of ['skills', 'agents'] as const) {
    const ref = db.doc(`moderation_state/seo_${KIND[collection]}`)
    const data = (await ref.get()).data() ?? {}
    for (const field of ['items', 'failures']) {
      for (const id of Object.keys((data[field] as object | undefined) ?? {})) {
        if (owners.has(`${collection}/${id}`)) continue
        bump(`search names of deleted ${KIND[collection]}s`)
        if (options.apply)
          await ref.set(
            { [field]: { [id]: FieldValue.delete() } },
            { merge: true },
          )
      }
    }
  }

  // Comments that were "deleted" by hiding them keep their words.
  const hidden = await db
    .collectionGroup('comments')
    .where('deleted', '==', true)
    .get()
  for (const row of hidden.docs) {
    if (row.get('body') === '') continue
    bump('hidden comments that still hold text')
    if (options.apply) await row.ref.update({ body: '' })
  }

  for (const [what, n] of Object.entries(report))
    log(`${options.apply ? 'Removed' : 'Would remove'} ${n} ${what}`)
  if (Object.keys(report).length === 0) log('Nothing left behind.')
  return report
}

async function main() {
  const apply = process.argv.includes('--apply')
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
  if (
    apply &&
    !process.env.FIRESTORE_EMULATOR_HOST &&
    !process.argv.includes('--really')
  )
    throw new Error('Add --really to change the live database.')
  await purgeDeleted(getFirestore(app), { apply, log: console.log })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
