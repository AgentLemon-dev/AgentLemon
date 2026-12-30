import { useEmulators } from '@/lib/firebaseAuthInstance'
import { CONNECTOR_ORIGIN } from './connectorConfig'

type Work =
  { kind: 'agent' | 'skill' | 'council'; id: string } | { kind: 'freeze' }

/**
 * Asks the connector to start the waiting job now instead of at its next timed
 * run (docs/SAFETY_REVIEW.md). Never awaited and never shown: when it fails,
 * the timer does the same work a few minutes later.
 */
export function wakeJobs(work: Work): void {
  // Practice mode must never reach the live jobs.
  if (useEmulators) return
  void (async () => {
    const { getFirebaseServices } = await import('../lib/firebase')
    const token = await getFirebaseServices().auth.currentUser?.getIdToken()
    if (!token) return
    await fetch(`${CONNECTOR_ORIGIN}/wake`, {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      // Survives leaving the page right after saving.
      keepalive: true,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(work),
    })
  })().catch(() => {})
}

/** After a save: wakes the review when the item now waits to go public. */
export function wakeReview(
  kind: 'agent' | 'skill' | 'council',
  id: string,
  visibility: string,
): void {
  if (visibility === 'public') wakeJobs({ kind, id })
}
