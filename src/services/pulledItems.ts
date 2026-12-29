import { arrayRemove, arrayUnion, doc, setDoc } from 'firebase/firestore'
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
      return await setPulled(kind, id, true)
    } catch (error) {
      if (
        !window.confirm(
          'The copies could not be locked. OK tries again. Cancel leaves them unlocked.',
        )
      )
        throw error
    }
  }
}

/** Approving an item again takes it off the removed list, unlocking copies. */
export async function releasePull(kind: CopyKind, id: string): Promise<void> {
  try {
    const { savedCopiesStore } = await import('./savedCopiesStore')
    if (!(await (await savedCopiesStore()).pulled()).has(`${kind}:${id}`))
      return
    await setPulled(kind, id, false)
  } catch {
    window.alert(
      'Approved, but saved copies are still locked. Approve or restore it again to unlock them.',
    )
  }
}
