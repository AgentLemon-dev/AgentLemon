import { useEmulators } from '@/lib/firebaseAuthInstance'
import { CONNECTOR_ORIGIN } from './connectorConfig'

type Work =
  | { kind: 'picture'; id?: string }
  | { kind: 'agent' | 'skill' | 'council'; id: string }
  | { kind: 'freeze' | 'stack' | 'removal' | 'export' }

/**
 * Waits before each try. The connector accepts a save for two minutes, and one
 * account every 25 seconds, so the last try falls after that gap.
 */
export const TRY_AFTER_MS = [0, 5_000, 30_000]

/** Runs `attempt` until one succeeds. Exported for its test. */
export async function tryAFewTimes(
  attempt: () => Promise<boolean>,
  sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
): Promise<boolean> {
  for (const wait of TRY_AFTER_MS) {
    if (wait) await sleep(wait)
    if (await attempt().catch(() => false)) return true
  }
  return false
}

/**
 * Asks the connector to start the waiting job now instead of at its next timed
 * run (docs/SAFETY_REVIEW.md). Never awaited and never shown: when every try
 * fails, the timer does the same work a few minutes later.
 */
export function wakeJobs(work: Work): void {
  // Practice mode must never reach the live jobs.
  if (import.meta.env?.VITE_PRACTICE === '1' || useEmulators) return
  void tryAFewTimes(async () => {
    const { getFirebaseServices } = await import('../lib/firebase')
    const token = await getFirebaseServices().auth.currentUser?.getIdToken()
    // Signed out since the save: another try cannot help. Only a removal
    // request can come from someone who is signed out.
    if (!token && work.kind !== 'removal') return true
    const response = await fetch(`${CONNECTOR_ORIGIN}/wake`, {
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      // Survives leaving the page right after saving.
      keepalive: true,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(work),
    })
    return response.ok
  })
}

/** After a save: wakes the review when the item now waits to go public. */
export function wakeReview(
  kind: 'agent' | 'skill' | 'council',
  id: string,
  visibility: string,
): void {
  if (visibility === 'public') wakeJobs({ kind, id })
}

/**
 * After a reviewer approves, rejects or restores: the public files change now,
 * so rebuild them instead of waiting for the hourly run.
 */
export function wakeExport(): void {
  wakeJobs({ kind: 'export' })
}

/** After an intimate image report is saved: emails the owners now. */
export function wakeRemovalRequest(): void {
  wakeJobs({ kind: 'removal' })
}
