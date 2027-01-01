// Cleans up what earlier deletions left behind (docs/ACCOUNT_DELETION.md).
// Until now, deleting an item removed only the item. Its old versions, its
// votes, comments and reports, and its review notes stayed in the database,
// and a deleted comment kept its text. This finds those leftovers.
//
// Safe by default: it only counts unless it is given --apply. Nothing in the
// repository runs it with --apply; a person starts it by hand after reading
// the dry-run counts. Running it twice is harmless.
import { pathToFileURL } from 'node:url'
import { type Firestore } from 'firebase-admin/firestore'
import { ITEM_COLLECTIONS, VERSIONS, type Report } from './accountErasure'
import { readOfficial, SEED_OWNER } from './officialAccount'
import { retireGoneAddresses } from './retireAddresses'
import { dropStaleVotes } from './staleVotes'

const itemRef = (db: Firestore, collection: string, id: string) =>
  db.doc(`${collection}/${id}`)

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

  // First: the leftovers removed below are how a deleted address is known.
  if (options.apply) await retireGoneAddresses(db, { apply: true })

  // Which items still exist, and who owns them.
  const owners = new Map<string, string | undefined>()
  for (const collection of ITEM_COLLECTIONS) {
    for (const ref of await db.collection(collection).listDocuments()) {
      const snap = await ref.get()
      if (snap.exists)
        owners.set(`${collection}/${ref.id}`, snap.get('owner_uid'))
      else {
        // A ghost: no document, but comments, votes or reports still hang
        // under it. The reports of a held address stay with the hold, so
        // deleting and republishing cannot clear it.
        const hold = `moderation_holds/${KIND[collection]}_${ref.id}`
        const held = (await db.doc(hold).get()).exists
        const subs = (await ref.listCollections()).filter(
          (sub) => !(held && sub.id === 'reports'),
        )
        if (subs.length === 0) continue
        bump(`${collection} subcollections of deleted items`)
        // Look again just before deleting: an item published a moment ago is
        // not a ghost. Only what hangs under it goes, never its own document.
        if (options.apply && !(await ref.get()).exists)
          for (const sub of subs) await db.recursiveDelete(sub)
      }
    }
  }

  // Votes from a deleted item, under a new one published at its address.
  for (const key of owners.keys()) {
    const [collection, id] = key.split('/')
    if (collection !== 'agents' && collection !== 'skills') continue
    const n = await dropStaleVotes(db, collection, id, {
      apply: options.apply,
    })
    const what = `${collection} votes left from an earlier item`
    if (n) report[what] = (report[what] ?? 0) + n
  }

  // Starter items change owner by hand (docs/OFFICIAL_ACCOUNT.md), in several
  // steps, so their versions can differ from the item for a while. Never ours
  // to delete.
  const official = (await readOfficial(db))?.uid
  const starter = (uid: unknown) =>
    uid === SEED_OWNER || (official !== undefined && uid === official)

  // Old version snapshots of an item that is gone, or that someone else now
  // owns. The decision is made again inside a transaction right before the
  // delete, so an item published during the sweep never loses its snapshot.
  for (const collection of ITEM_COLLECTIONS) {
    for (const ref of await db
      .collection(VERSIONS[collection])
      .listDocuments()) {
      const itemRef = db.doc(
        `${collection}/${ref.id.slice(0, ref.id.lastIndexOf('@'))}`,
      )
      const doomed = await db.runTransaction(async (tx) => {
        const [version, item] = await Promise.all([
          tx.get(ref),
          tx.get(itemRef),
        ])
        if (!version.exists) return false
        if (version.get('owner_uid') === SEED_OWNER) return false
        if (item.exists) {
          const [now, then] = [item.get('owner_uid'), version.get('owner_uid')]
          if (now === then || starter(now)) return false
        }
        if (options.apply) tx.delete(ref)
        return true
      })
      if (doomed) bump(VERSIONS[collection])
    }
  }

  // Review notes and requests for items that no longer exist. Holds are kept:
  // an address held for reports stays held if something is published there.
  for (const name of ['safety_reviews', 'review_requests']) {
    for (const ref of await db.collection(name).listDocuments()) {
      const [kind, ...rest] = ref.id.split('_')
      const collection = ITEM_COLLECTIONS.find((c) => KIND[c] === kind)
      if (!collection || owners.has(`${collection}/${rest.join('_')}`)) continue
      if (
        await itemRef(db, collection, rest.join('_'))
          .get()
          .then((x) => x.exists)
      )
        continue
      bump(name)
      if (options.apply) await ref.delete()
    }
  }

  // Search names are not touched here: the sample items have names too and
  // are not in the database, so a name cannot be told apart from a leftover.

  // Comments that were "deleted" by hiding them keep their words.
  const hidden = await db
    .collectionGroup('comments')
    .where('deleted', '==', true)
    .get()
  for (const row of hidden.docs) {
    if (row.get('body') === '') continue
    bump('hidden comments that still hold text')
    if (options.apply)
      await db.runTransaction(async (tx) => {
        const fresh = await tx.get(row.ref)
        if (fresh.exists && fresh.get('deleted') === true)
          tx.update(row.ref, { body: '' })
      })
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
