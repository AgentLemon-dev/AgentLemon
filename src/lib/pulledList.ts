/**
 * The removed-as-harmful list (`pulled_items/current`) as the pages see it.
 * The static catalog only drops an item at its next rebuild, so until then
 * signed-in people hide listed items. A listed item that an admin approved
 * again still shows: the list locks saved copies, not approved items. One read, at most every two minutes per tab.
 * Signed-out visitors never read it (invariant 3).
 */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { builtAt, useLiveDelta } from './liveCatalog'
import type { LiveDelta } from './liveMerge'
import { catalogIsNewer, hiddenKeys } from './pulledState'
import { readPulled } from './pulled'

export const PULLED_REFRESH_MS = 2 * 60 * 1000

export interface PulledList {
  keys: ReadonlySet<string>
  /** When the list last changed, or empty when unknown. */
  updatedAt: string
}

const EMPTY: PulledList = { keys: new Set(), updatedAt: '' }

let snapshot = EMPTY
let current: Promise<PulledList> | undefined
let fetchedAt = 0
const listeners = new Set<() => void>()

async function read(): Promise<PulledList> {
  const [{ getFirebaseServices }, { doc, getDoc }] = await Promise.all([
    import('./firebase'),
    import('firebase/firestore'),
  ])
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  const data = (await getDoc(doc(db, 'pulled_items', 'current'))).data()
  return {
    keys: readPulled(data),
    updatedAt: typeof data?.updated_at === 'string' ? data.updated_at : '',
  }
}

/** For signed-in callers only. Never rejects: a failed read keeps the last list. */
export function loadPulled(now = Date.now()): Promise<PulledList> {
  if (!current || now - fetchedAt > PULLED_REFRESH_MS) {
    fetchedAt = now
    current = read().then(
      (next) => {
        snapshot = next
        for (const notify of listeners) notify()
        return next
      },
      () => {
        current = undefined
        return snapshot
      },
    )
  }
  return current
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const get = () => snapshot

/** The `kind:id` keys to hide. Empty while loading and while signed out. */
export function usePulled(): ReadonlySet<string> {
  const { status } = useAuth()
  const signedIn = status === 'signed-in'
  const list = useSyncExternalStore(subscribe, get, get)
  useEffect(() => {
    if (!signedIn) return
    void loadPulled()
    const visible = () => {
      if (!document.hidden) void loadPulled()
    }
    document.addEventListener('visibilitychange', visible)
    return () => document.removeEventListener('visibilitychange', visible)
  }, [signedIn])
  const stale = !catalogIsNewer(builtAt(), list.updatedAt)
  const live: LiveDelta | null = useLiveDelta(stale && list.keys.size > 0)
  const hidden = useMemo(
    () => hiddenKeys(list.keys, list.updatedAt, builtAt(), live),
    [list, live],
  )
  return signedIn ? hidden : EMPTY.keys
}

/** Drops listed rows. With nothing listed the same array comes back. */
export function withoutKeys<T extends { id: string }>(
  keys: ReadonlySet<string>,
  kind: 'agent' | 'skill' | 'council',
  rows: readonly T[],
): T[] {
  return keys.size === 0
    ? (rows as T[])
    : rows.filter((row) => !keys.has(`${kind}:${row.id}`))
}

export function useWithoutPulled() {
  const keys = usePulled()
  return useCallback(
    <T extends { id: string }>(
      kind: 'agent' | 'skill' | 'council',
      rows: readonly T[],
    ) => withoutKeys(keys, kind, rows),
    [keys],
  )
}
