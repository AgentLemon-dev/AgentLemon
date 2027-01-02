/**
 * Used web addresses, for the address boxes (src/services/addressUsed.ts).
 * The form checks the address it is about to use; one that is used counts as
 * taken, so the next suggestion is picked and checked in turn. Signed-out
 * visitors never read anything (README section 3, rule 3).
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { isReservedId } from './reservedIds'
import type { RetiredKind } from './retiredAddress'

/** Wait for typing to stop, so a name costs one check and not one per letter. */
const DELAY_MS = 400

// A used address never frees up, so only those answers are kept.
let found: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()

async function check(kind: RetiredKind, id: string) {
  const [{ getFirebaseServices }, { addressUsed }] = await Promise.all([
    import('./firebase'),
    import('@/services/addressUsed'),
  ])
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  if (!(await addressUsed(db, kind, id))) return
  found = new Set([...found, `${kind}:${id}`])
  for (const notify of listeners) notify()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const get = () => found

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** `taken` plus the used ids of this kind seen so far. */
export function useWithUsed(
  kind: RetiredKind,
  taken: Set<string> | null,
): Set<string> | null {
  const all = useSyncExternalStore(subscribe, get, get)
  return useMemo(() => {
    const ids = [...all]
      .filter((key) => key.startsWith(`${kind}:`))
      .map((key) => key.slice(kind.length + 1))
    return ids.length ? new Set([...(taken ?? []), ...ids]) : taken
  }, [all, kind, taken])
}

/**
 * Checks the new address a form is showing, and says whether the answer is
 * still on its way. Pass null when the address is not a new one.
 */
export function useCheckAddress(
  kind: RetiredKind,
  candidate: string | null,
): boolean {
  const { status } = useAuth()
  // Sample ids have their own rule: the official account may put one back.
  const key =
    status === 'signed-in' &&
    candidate &&
    SLUG.test(candidate) &&
    !isReservedId(kind, candidate)
      ? `${kind}:${candidate}`
      : null
  const [answered, setAnswered] = useState<string | null>(null)
  useEffect(() => {
    if (!key) return
    let current = true
    const timer = setTimeout(
      () =>
        void check(kind, key.slice(kind.length + 1))
          // Saving checks again, so a failed read only loses the warning.
          .catch(() => {})
          .then(() => {
            if (current) setAnswered(key)
          }),
      DELAY_MS,
    )
    return () => {
      current = false
      clearTimeout(timer)
      setAnswered(null)
    }
  }, [kind, key])
  return key !== null && answered !== key && !found.has(key)
}
