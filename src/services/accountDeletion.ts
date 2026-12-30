import { doc, serverTimestamp, setDoc } from 'firebase/firestore'
import { getFirebaseServices } from '@/lib/firebase'

/**
 * Asks for the signed-in account to be erased. A scheduled job does the
 * erasing with Admin access, because the security rules stop a browser from
 * removing other people's copies of votes, follows and old versions. The
 * request holds no personal detail: its document id is the account id.
 */
export async function requestAccountDeletion(): Promise<void> {
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  const user = auth.currentUser
  if (!user) throw new Error('Sign in to delete your account')
  await setDoc(doc(db, 'account_deletions', user.uid), {
    requested_at: serverTimestamp(),
  })
}
