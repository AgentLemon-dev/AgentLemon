// The one setting that names the official AgentLemon account (README section
// 4, proposed 2026-12-27): the document official_account/current with the
// account's id. Missing, empty or unreadable means "no official account", which
// is how the site behaved before the setting existed.
import { doc, getDoc } from 'firebase/firestore'
import { getFirebaseServices } from '@/lib/firebase'

let cached: Promise<string | null> | null = null

/** Reads the setting. Throws when it cannot be read; null means none is set. */
export async function readOfficialUid(): Promise<string | null> {
  const { db } = getFirebaseServices()
  const snap = await getDoc(doc(db, 'official_account', 'current'))
  const uid = snap.exists() ? snap.data().uid : null
  return typeof uid === 'string' && uid.length > 0 ? uid : null
}

/** Reads the setting once per page load. A failure answers null (no official account). */
export function getOfficialUid(): Promise<string | null> {
  cached ??= readOfficialUid().catch(() => null)
  return cached
}

/** For tests and for a sign-out: forget what was read. */
export function forgetOfficialUid() {
  cached = null
}
