import { doc, getDocFromServer, setDoc } from 'firebase/firestore'
import {
  emptyBellSeen,
  readBellSeen,
  type BellSeenDoc,
} from '../lib/bellAlerts'

/** The signed-in person's bell record, loading Firebase on first use. */
export async function bellSeenStore() {
  const { getFirebaseServices } = await import('../lib/firebase')
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  if (!auth.currentUser) throw new Error('Sign in to see updates.')
  const ref = doc(db, 'users', auth.currentUser.uid, 'private', 'bell_seen')
  return {
    async load(): Promise<BellSeenDoc> {
      const snapshot = await getDocFromServer(ref)
      return (
        (snapshot.exists() ? readBellSeen(snapshot.data()) : null) ??
        emptyBellSeen(new Date())
      )
    },
    async save(next: BellSeenDoc): Promise<void> {
      await setDoc(ref, next)
    },
  }
}
