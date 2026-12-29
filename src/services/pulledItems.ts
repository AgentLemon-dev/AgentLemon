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
    window.confirm(
      'Was it harmful? OK locks every saved copy of it. Cancel leaves copies alone.',
    )
  )
    await setPulled(kind, id, true)
}
