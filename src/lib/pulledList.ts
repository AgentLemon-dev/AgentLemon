/**
 * The removed-as-harmful list (`pulled_items/current`) as the pages see it.
 * The static catalog only drops an item at its next rebuild, so signed-in
 * people hide listed items. A listed item that an admin approved again still
 * shows: the list locks saved copies, not approved items. Refreshed at most
 * every two minutes per tab. Signed-out visitors never read it (invariant 3).
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { agentRepository } from './agentRepository'
import { loadLiveDelta } from './liveCatalog'
import { readPulled } from './pulled'
import { restoredKeys } from './pulledState'
import { skillRepository } from './skillRepository'

export const PULLED_REFRESH_MS = 2 * 60 * 1000

export interface PulledList {
  /** Everything on the list. */
  keys: ReadonlySet<string>
  /** Listed items that are still down, so pages hide them. */
  gone: ReadonlySet<string>
  /** When the list last changed, or empty when unknown. */
  updatedAt: string
  /** False when the list could not be read from the server. */
  readOk: boolean
}

const EMPTY: PulledList = {
  keys: new Set(),
  gone: new Set(),
  updatedAt: '',
  readOk: false,
}

let snapshot = EMPTY
let current: Promise<PulledList> | undefined
let fetchedAt = 0
const listeners = new Set<() => void>()

/**
 * `kind:id` of everything pages can show: the static catalog files, plus the
 * live items, such as one corrected and approved after a rebuild dropped it.
 */
async function catalogKeys(): Promise<Set<string>> {
  const { publicCouncils } = await import('@/services/councilPublic')
  const [agents, skills, councils, live] = await Promise.all([
    agentRepository.listAgents().catch(() => []),
    skillRepository
      .listSkills()
      .then((r) => r.skills)
      .catch(() => []),
    publicCouncils.list().catch(() => []),
    loadLiveDelta(),
  ])
  return new Set([
    ...live.agents.map((a) => `agent:${a.id}`),
    ...live.skills.map((s) => `skill:${s.id}`),
    ...agents.map((a) => `agent:${a.id}`),
    ...skills.map((s) => `skill:${s.id}`),
    ...councils.map((c) => `council:${c.id}`),
  ])
}

async function read(): Promise<PulledList> {
  const [{ getFirebaseServices }, { doc, getDocFromServer }] =
    await Promise.all([import('./firebase'), import('firebase/firestore')])
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  const data = (
    await getDocFromServer(doc(db, 'pulled_items', 'current'))
  ).data()
  const keys = readPulled(data)
  const back =
    keys.size === 0
      ? new Set<string>()
      : await restoredKeys(keys, await catalogKeys(), async (key) => {
          const at = key.indexOf(':')
          const item = (
            await getDocFromServer(
              doc(db, `${key.slice(0, at)}s`, key.slice(at + 1)),
            )
          ).data()
          return (
            item?.visibility === 'public' && item.review_status === 'approved'
          )
        })
  return {
    keys,
    gone: new Set([...keys].filter((key) => !back.has(key))),
    updatedAt: typeof data?.updated_at === 'string' ? data.updated_at : '',
    readOk: true,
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
        return { ...snapshot, readOk: false }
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
  return signedIn ? list.gone : EMPTY.gone
}

/** Everything on the list, approved again or not. Empty while signed out. */
export function useRemoved(): ReadonlySet<string> {
  const { status } = useAuth()
  const signedIn = status === 'signed-in'
  const list = useSyncExternalStore(subscribe, get, get)
  useEffect(() => {
    if (signedIn) void loadPulled()
  }, [signedIn])
  return signedIn ? list.keys : EMPTY.keys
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
