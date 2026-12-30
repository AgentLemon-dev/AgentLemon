import {
  doc,
  getDoc,
  getDocFromServer,
  runTransaction,
  type Firestore,
} from 'firebase/firestore'
import {
  emptyCopies,
  readSavedCopies,
  type SavedCopiesDoc,
} from '../lib/savedCopies'
import { readPulled } from '../lib/pulled'
import { clearSavedCache } from '../lib/savedCopiesCache'

const unreadable = 'Your saved copies could not be read.'

export function createSavedCopiesStore(db: Firestore, uid: string) {
  const ref = () => doc(db, 'users', uid, 'private', 'saved_copies')
  return {
    async load(): Promise<SavedCopiesDoc> {
      const snapshot = await getDocFromServer(ref())
      if (!snapshot.exists()) return emptyCopies(new Date())
      const parsed = readSavedCopies(snapshot.data())
      if (!parsed) throw new Error(unreadable)
      return parsed
    },
    async change(
      change: (current: SavedCopiesDoc) => SavedCopiesDoc,
    ): Promise<SavedCopiesDoc> {
      const saved = await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref())
        const current = snapshot.exists()
          ? readSavedCopies(snapshot.data())
          : emptyCopies(new Date())
        if (!current) throw new Error(unreadable)
        const next = change(current)
        if (!readSavedCopies(next))
          throw new Error('Your saved copies could not be saved.')
        transaction.set(ref(), next)
        return next
      })
      clearSavedCache()
      return saved
    },
    async pulled(): Promise<ReadonlySet<string>> {
      // getDoc asks the server and only falls back to the cache when offline.
      const snapshot = await getDoc(doc(db, 'pulled_items', 'current'))
      return readPulled(snapshot.data())
    },
  }
}

/** The signed-in person's store, loading Firebase on first use. */
export async function savedCopiesStore() {
  const { getFirebaseServices } = await import('../lib/firebase')
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  if (!auth.currentUser) throw new Error('Sign in to save items.')
  return createSavedCopiesStore(db, auth.currentUser.uid)
}
