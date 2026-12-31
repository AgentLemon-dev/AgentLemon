/**
 * Councils approved or edited since the site was built, for signed-in people.
 * The Councils page reads a file that only a rebuild changes. Same window,
 * limit and two minute refresh as agents and skills (liveCatalog.ts), but read
 * only when someone opens that page.
 */
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import type { CouncilIndexEntry } from '@/types/council'
import { publicCouncils } from '@/services/councilPublic'
import { agentRepository } from './agentRepository'
import { LIVE_LIMIT, LIVE_REFRESH_MS, liveSince, liveUntil } from './liveMerge'
import { skillRepository } from './skillRepository'
import { markPending } from './verification'

declare const __CATALOG_BUILT_AT__: string | undefined

let current: Promise<CouncilIndexEntry[]> | undefined
let fetchedAt = 0

async function read(since: string): Promise<CouncilIndexEntry[]> {
  const [
    { getFirebaseServices },
    { collection, getDocs, limit, orderBy, query, where },
    { liveCouncilEntries, newerCouncils },
    listed,
    agents,
    skills,
  ] = await Promise.all([
    import('./firebase'),
    import('firebase/firestore'),
    import('./liveCouncilEntries'),
    publicCouncils.list(),
    agentRepository.listAgents(),
    skillRepository.listSkills().then((r) => (r.state === 'ready' ? r : null)),
  ])
  const snap = await getDocs(
    query(
      collection(getFirebaseServices().db, 'councils'),
      where('visibility', '==', 'public'),
      where('review_status', '==', 'approved'),
      where('stats.updated_at', '>', since),
      where('stats.updated_at', '<=', liveUntil()),
      orderBy('stats.updated_at', 'desc'),
      limit(LIVE_LIMIT),
    ),
  )
  const entries = liveCouncilEntries(
    snap.docs.map((d) => ({ id: d.id, data: d.data() })),
    [
      ...agents.map((a) => ({ ...a, kind: 'agent' as const })),
      ...(skills?.skills ?? []).map((s) => ({ ...s, kind: 'skill' as const })),
    ],
  )
  // The review file may not cover this text yet, so never show an older badge.
  markPending('council', newerCouncils(entries, listed))
  return entries
}

function load(): Promise<CouncilIndexEntry[]> {
  const since = liveSince(
    typeof __CATALOG_BUILT_AT__ === 'string' ? __CATALOG_BUILT_AT__ : undefined,
  )
  if (!since) return Promise.resolve([])
  if (!current || Date.now() - fetchedAt > LIVE_REFRESH_MS) {
    fetchedAt = Date.now()
    // A failure leaves the static list as it is.
    current = read(since).catch(() => [])
  }
  return current
}

/** Empty until it loads, and always empty for signed-out visitors. */
export function useLiveCouncils(enabled: boolean): CouncilIndexEntry[] {
  const signedIn = useAuth().status === 'signed-in'
  const [entries, setEntries] = useState<CouncilIndexEntry[]>([])
  useEffect(() => {
    if (!enabled || !signedIn) return
    let active = true
    void load().then((next) => active && setEntries(next))
    return () => {
      active = false
    }
  }, [enabled, signedIn])
  return signedIn ? entries : []
}
