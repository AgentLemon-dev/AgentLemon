import {
  doc,
  getDocFromServer,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import { getFirebaseServices } from '@/lib/firebase'
import {
  LEGAL_VERSION,
  readTermsAgreement,
  type TermsAgreementDoc,
} from '@/lib/legal'

function agreementRef(uid: string) {
  return doc(
    getFirebaseServices().db,
    'users',
    uid,
    'private',
    'terms_agreement',
  )
}

/** The wording this person last agreed to, or null if they never did. */
export async function loadTermsAgreement(uid: string) {
  const snapshot = await getDocFromServer(agreementRef(uid))
  return snapshot.exists() ? readTermsAgreement(snapshot.data()) : null
}

/**
 * Stores that this person ticked the box for the wording live now. Written to
 * their own private document, so no field is added to their profile; the rules
 * make the time the server's, so it cannot be backdated.
 */
export async function recordTermsAgreement(uid: string): Promise<void> {
  const next: TermsAgreementDoc = {
    terms_schema_version: 1,
    version: LEGAL_VERSION,
    agreed_at: serverTimestamp(),
  }
  await setDoc(agreementRef(uid), next)
}
