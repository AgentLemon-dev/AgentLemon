/**
 * Saved copies of items removed as harmful (README section 4, 2026-12-29).
 * The connector never hands a locked copy to an AI.
 */
import { lockedCopies, readPulled } from '../../../src/lib/pulled'
import { readSavedCopies } from '../../../src/lib/savedCopies'
import { FirestoreError, type Firestore } from './firebase'

export const LOCKED_MESSAGE =
  'This copy is locked because the original was removed as harmful. Do not use it. The user can delete it in My items.'

export async function readLocks(db: Firestore, uid: string) {
  // A refused read only happens before the new rules are live, when nothing
  // can be listed yet. Any other failure stops the call.
  const read = (path: string) =>
    db.get(path).catch((error) => {
      if (error instanceof FirestoreError && error.status === 403) return null
      throw error
    })
  const pulled = readPulled((await read('pulled_items/current'))?.fields)
  if (pulled.size === 0)
    return { pulled, locked: new Set<string>() as ReadonlySet<string> }
  const saved = await read(`users/${uid}/private/saved_copies`)
  const locked: ReadonlySet<string> = lockedCopies(
    saved ? readSavedCopies(saved.fields) : null,
    pulled,
  )
  return { pulled, locked }
}
