// Retires the addresses of items that were deleted before addresses were
// retired at delete time (README section 4, 2027-01-01). It finds them in
// whatever a deletion left behind. The site export uses up its markers and the
// weekly cleanup removes old versions, so many earlier addresses left no trace
// and cannot be recovered. The removed-as-harmful list is kept for good.
//
// It only adds empty records (src/lib/retiredAddress.ts), never changes or
// deletes anything, and is safe to run again.
import { type Firestore } from 'firebase-admin/firestore'
import {
  retiredPath,
  RETIRED_COLLECTION,
  type RetiredKind,
} from '../src/lib/retiredAddress'
import { ITEM_COLLECTIONS, VERSIONS } from './accountErasure'

const KIND = { agents: 'agent', skills: 'skill', councils: 'council' } as const
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

export async function retireGoneAddresses(
  db: Firestore,
  options: { apply: boolean; log?: (line: string) => void },
): Promise<number> {
  // Addresses something once used, as `kind:id`.
  const seen = new Set<string>()
  const add = (kind: RetiredKind, id: string) => {
    if (SLUG.test(id)) seen.add(`${kind}:${id}`)
  }
  const idsIn = async (path: string) =>
    (await db.collection(path).listDocuments()).map((ref) => ref.id)

  for (const collection of ITEM_COLLECTIONS) {
    const kind = KIND[collection]
    // Deleted items with votes or comments still under them.
    for (const id of await idsIn(collection)) add(kind, id)
    // Approved versions are named id@version.
    for (const pin of await idsIn(VERSIONS[collection]))
      add(kind, pin.slice(0, pin.lastIndexOf('@')))
    // Markers the site export has not used up yet.
    for (const id of await idsIn(`export_sources/${collection}/changes`))
      add(kind, id)
  }
  for (const name of ['safety_reviews', 'review_requests', 'removed_items'])
    for (const key of await idsIn(name)) {
      const at = key.indexOf('_')
      const kind = key.slice(0, at)
      if (kind === 'agent' || kind === 'skill' || kind === 'council')
        add(kind, key.slice(at + 1))
    }
  const pulled = (await db.doc('pulled_items/current').get()).get('keys')
  for (const key of Array.isArray(pulled) ? (pulled as string[]) : []) {
    const [kind, id = ''] = key.split(':')
    if (kind === 'agent' || kind === 'skill' || kind === 'council')
      add(kind, id)
  }

  const retired = new Set(await idsIn(RETIRED_COLLECTION))
  let count = 0
  for (const key of seen) {
    const [kind, id] = key.split(':') as [RetiredKind, string]
    const path = await retiredPath(kind, id)
    if (retired.has(path.split('/')[1]!)) continue
    // One that exists now keeps its address; deleting it will retire it.
    if ((await db.doc(`${kind}s/${id}`).get()).exists) continue
    count += 1
    if (options.apply) await db.doc(path).set({})
  }
  // Counts only: the repository is public and so are its job logs.
  options.log?.(
    `${options.apply ? 'Retired' : 'Would retire'} ${count} addresses of deleted items.`,
  )
  return count
}
