/**
 * Used-up web addresses, for the address boxes (src/lib/retiredAddress.ts).
 * The form checks the address it is about to use; one that is used up counts
 * as taken, so the next suggestion is picked and checked in turn. Signed-out
 * visitors never read anything (README section 3, rule 3).
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { isReservedId } from './reservedIds'
import { retiredPath, type RetiredKind } from './retiredAddress'

/** Wait for typing to stop, so a name costs one read and not one per letter. */
const DELAY_MS = 400

let found: ReadonlySet<string> = new Set()
const asked = new Set<string>()
const listeners = new Set<() => void>()

async function check(kind: RetiredKind, id: string) {
  const key = `${kind}:${id}`
  // Sample ids have their own rule: the official account may put one back.
  if (asked.has(key) || isReservedId(kind, id)) return
  asked.add(key)
  try {
    const [{ getFirebaseServices }, { doc, getDocFromServer }] =
      await Promise.all([import('./firebase'), import('firebase/firestore')])
    const { db, auth } = getFirebaseServices()
    await auth.authStateReady()
    const record = await getDocFromServer(doc(db, await retiredPath(kind, id)))
    if (!record.exists()) return
    found = new Set([...found, key])
    for (const notify of listeners) notify()
  } catch {
    // Saving checks again, so a failed read only loses the early warning.
    asked.delete(key)
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const get = () => found

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** `taken` plus the used-up ids of this kind seen so far. */
export function useWithRetired(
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

/** Checks the new address a form is showing. Pass null when it is not new. */
export function useCheckRetired(kind: RetiredKind, candidate: string | null) {
  const { status } = useAuth()
  const signedIn = status === 'signed-in'
  useEffect(() => {
    if (!signedIn || !candidate || !SLUG.test(candidate)) return
    const timer = setTimeout(() => void check(kind, candidate), DELAY_MS)
    return () => clearTimeout(timer)
  }, [kind, candidate, signedIn])
}
