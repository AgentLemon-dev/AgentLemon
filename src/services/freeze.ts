// Account freeze (docs/ACCOUNT_FREEZE.md). A frozen account is the document
// `frozen_accounts/<uid>`. The security rules read it, so the lock-out is
// immediate for the site and the connector. Only an admin writes it.
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import { getFirebaseServices } from '@/lib/firebase'
import { wakeJobs } from './wakeJobs'

export interface FrozenAccount {
  uid: string
  handle: string | null
  note: string
  frozenAt: Date | null
  frozenBy: string
}

export const FREEZE_NOTE_MAX = 300
const PAGE = 50

/** One read for a signed-in person: is this account frozen, and why? */
export async function readOwnFreeze(uid: string): Promise<string | null> {
  const snap = await getDoc(
    doc(getFirebaseServices().db, 'frozen_accounts', uid),
  )
  return snap.exists() ? ((snap.get('note') as string) ?? '') : null
}

async function handleOf(uid: string): Promise<string | null> {
  try {
    const snap = await getDocFromServer(
      doc(getFirebaseServices().db, 'users', uid),
    )
    return (snap.get('handle') as string | undefined) ?? null
  } catch {
    return null
  }
}

export async function listFrozen(): Promise<FrozenAccount[]> {
  const snap = await getDocsFromServer(
    query(
      collection(getFirebaseServices().db, 'frozen_accounts'),
      orderBy('frozen_at', 'desc'),
      limit(PAGE),
    ),
  )
  return Promise.all(
    snap.docs.map(async (row) => ({
      uid: row.id,
      handle: await handleOf(row.id),
      note: (row.get('note') as string) ?? '',
      frozenAt: row.get('frozen_at')?.toDate?.() ?? null,
      frozenBy: row.get('frozen_by') as string,
    })),
  )
}

/** A username (with or without @) or an account id, to an account id. */
export async function resolveAccount(
  text: string,
): Promise<{ uid: string; handle: string | null } | null> {
  const { db } = getFirebaseServices()
  const clean = text.trim().replace(/^@/, '')
  if (!clean || clean.includes('/')) return null
  const handle = await getDocFromServer(doc(db, 'handles', clean.toLowerCase()))
  if (handle.exists()) {
    const uid = handle.get('uid') as string | undefined
    return uid ? { uid, handle: clean.toLowerCase() } : null
  }
  const user = await getDocFromServer(doc(db, 'users', clean))
  return user.exists()
    ? { uid: clean, handle: (user.get('handle') as string | undefined) ?? null }
    : null
}

export async function freezeAccount(
  uid: string,
  by: string,
  note: string,
): Promise<void> {
  await setDoc(doc(getFirebaseServices().db, 'frozen_accounts', uid), {
    frozen_at: serverTimestamp(),
    frozen_by: by,
    note: note.trim().slice(0, FREEZE_NOTE_MAX),
  })
  wakeJobs({ kind: 'freeze' })
}

export async function unfreezeAccount(uid: string): Promise<void> {
  await deleteDoc(doc(getFirebaseServices().db, 'frozen_accounts', uid))
  wakeJobs({ kind: 'freeze' })
}
