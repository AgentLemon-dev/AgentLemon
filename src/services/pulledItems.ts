import {
  arrayRemove,
  arrayUnion,
  deleteDoc,
  doc,
  getDocFromServer,
  setDoc,
} from 'firebase/firestore'
import type { CopyKind } from '../lib/savedCopies'

/** Admins only (the rules enforce it). Lists or unlists a harmful item. */
export async function setPulled(
  kind: CopyKind,
  id: string,
  pulled: boolean,
): Promise<void> {
  const { getFirebaseServices } = await import('../lib/firebase')
  const { db } = getFirebaseServices()
  const key = `${kind}:${id}`
  await setDoc(
    doc(db, 'pulled_items', 'current'),
    {
      keys: pulled ? arrayUnion(key) : arrayRemove(key),
      updated_at: new Date().toISOString(),
    },
    { merge: true },
  )
  // Unlocked: the takedown note and any request for a review are finished.
  if (!pulled)
    await Promise.all(
      ['removed_items', 'review_requests'].map((name) =>
        deleteDoc(doc(db, name, `${kind}_${id}`)).catch(() => {}),
      ),
    )
}

/**
 * Notes which version was removed, so it can be restored unchanged later. A
 * request left from before the takedown is not a request to restore it.
 */
async function noteRemoval(kind: CopyKind, id: string): Promise<void> {
  const { getFirebaseServices } = await import('../lib/firebase')
  const { db } = getFirebaseServices()
  const item = (await getDocFromServer(doc(db, `${kind}s`, id))).data()
  if (item)
    await setDoc(doc(db, 'removed_items', `${kind}_${id}`), {
      kind,
      item_id: id,
      owner_uid: String(item.owner_uid),
      version: String(item.version),
      removed_at: new Date().toISOString(),
    })
  await deleteDoc(doc(db, 'review_requests', `${kind}_${id}`))
}

/** Asked after a take-down: a harmful item also locks every saved copy. */
export async function offerPull(kind: CopyKind, id: string): Promise<void> {
  if (
    !window.confirm(
      'Was it harmful? OK locks every saved copy of it. Cancel leaves copies alone.',
    )
  )
    return
  // The item has already left the queue, so this is the only chance to retry.
  for (;;) {
    try {
      await setPulled(kind, id, true)
      break
    } catch (error) {
      if (
        !window.confirm(
          'The copies could not be locked. OK tries again. Cancel leaves them unlocked.',
        )
      )
        throw error
    }
  }
  // Locking matters most. Without the note, restoring still works while the
  // author has not touched the item.
  await noteRemoval(kind, id).catch(() => {})
}

export const RELEASE_QUESTION =
  'This was removed as harmful, so saved copies of it are locked. If removing it was a mistake, type UNLOCK to unlock every saved copy. Copies that were shared stay private until their owners share them again. Leave this empty to keep them locked. While it stays on the removed list, new saves of it are locked too.'

interface Release {
  listed: (key: string) => Promise<boolean>
  ask: (question: string) => string | null
  remove: (kind: CopyKind, id: string) => Promise<void>
  warn: (message: string) => void
}

const release: Release = {
  listed: async (key) => {
    const { savedCopiesStore } = await import('./savedCopiesStore')
    return (await (await savedCopiesStore()).pulled()).has(key)
  },
  ask: (question) => window.prompt(question),
  remove: (kind, id) => setPulled(kind, id, false),
  warn: (message) => window.alert(message),
}

/**
 * Asked when a removed item is approved or restored. Approval alone never
 * unlocks: an author may have corrected the item while people still hold the
 * harmful text.
 */
export async function releasePull(
  kind: CopyKind,
  id: string,
  using: Release = release,
): Promise<void> {
  try {
    if (!(await using.listed(`${kind}:${id}`))) return
    if (using.ask(RELEASE_QUESTION)?.trim().toUpperCase() !== 'UNLOCK') return
    await using.remove(kind, id)
  } catch {
    using.warn('Approved, but the saved copies could not be unlocked.')
  }
}
