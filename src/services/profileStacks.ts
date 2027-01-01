import {
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import { parsePublicStacks, type PublicStack } from '../lib/profileStacks'

async function parts() {
  const { getFirebaseServices } = await import('../lib/firebase')
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  return { db, uid: auth.currentUser?.uid ?? null }
}

/** A person's public stacks. Empty when they have none or you cannot read them. */
export async function getProfileStacks(owner: string): Promise<PublicStack[]> {
  if (!owner || owner.includes('/')) return []
  const { db } = await parts()
  try {
    const snap = await getDoc(doc(db, 'profile_stacks', owner))
    return snap.exists() ? parsePublicStacks(snap.data()) : []
  } catch {
    return []
  }
}

export type FreshProfileStackResult =
  | { status: 'ok'; stack: PublicStack }
  | { status: 'missing' }
  | { status: 'error' }

/** Reads one shared stack fresh from the server, telling missing apart from error. */
export async function fetchFreshProfileStack(
  owner: string,
  stackId: string,
): Promise<FreshProfileStackResult> {
  if (!owner || owner.includes('/')) return { status: 'missing' }
  const { db } = await parts()
  try {
    const snap = await getDocFromServer(doc(db, 'profile_stacks', owner))
    if (!snap.exists()) return { status: 'missing' }
    const found = parsePublicStacks(snap.data()).find((s) => s.id === stackId)
    return found ? { status: 'ok', stack: found } : { status: 'missing' }
  } catch {
    return { status: 'error' }
  }
}

/** Replace the signed-in user's public stacks. */
export async function saveProfileStacks(stacks: PublicStack[]): Promise<void> {
  const { db, uid } = await parts()
  if (!uid) throw new Error('Sign in to share a stack.')
  await setDoc(doc(db, 'profile_stacks', uid), {
    stacks,
    updated_at: serverTimestamp(),
  })
}

export async function watchOwnProfileStacks(
  receive: (stacks: PublicStack[]) => void,
  failed: () => void,
) {
  const { db, uid } = await parts()
  if (!uid) return () => {}
  return onSnapshot(
    doc(db, 'profile_stacks', uid),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites)
        receive(parsePublicStacks(snap.data()))
    },
    failed,
  )
}

/** Update one owner's shares without overwriting another tab or a name verdict. */
export async function changeProfileStacks(
  edit: (latest: PublicStack[]) => PublicStack[],
) {
  const { db, uid } = await parts()
  if (!uid) throw new Error('Sign in to share a stack.')
  const ref = doc(db, 'profile_stacks', uid)
  const result = await runTransaction(db, async (tx) => {
    const before = parsePublicStacks((await tx.get(ref)).data())
    const after = edit(before)
    if (JSON.stringify(before) !== JSON.stringify(after))
      tx.set(ref, { stacks: after, updated_at: serverTimestamp() })
    return { before, after }
  })
  if (
    result.after.some(
      (entry) =>
        !result.before.some(
          (old) => old.id === entry.id && old.name === entry.name,
        ),
    )
  )
    void import('./wakeJobs').then(({ wakeJobs }) =>
      wakeJobs({ kind: 'stack' }),
    )
  return result.after
}
