import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import {
  EMPTY_DELTA,
  LIVE_LIMIT,
  LIVE_REFRESH_MS,
  liveSince,
  skillIndexEntry,
  type LiveDelta,
} from './liveMerge'
import { rememberLiveVersions } from './liveVersions'

declare const __CATALOG_BUILT_AT__: string | undefined

/** When this build read the catalog; unset outside a real build. */
function builtAt(): string | undefined {
  return typeof __CATALOG_BUILT_AT__ === 'string'
    ? __CATALOG_BUILT_AT__
    : undefined
}

let current: Promise<LiveDelta> | undefined
let fetchedAt = 0

async function fetchDelta(since: string): Promise<LiveDelta> {
  const [
    { getFirebaseServices },
    { collection, getDocs, limit, orderBy, query, where },
    { liveAgentManifests, liveSkillManifests },
  ] = await Promise.all([
    import('./firebase'),
    import('firebase/firestore'),
    import('./liveRecords'),
  ])
  const { db } = getFirebaseServices()
  const newest = (name: 'skills' | 'agents') =>
    getDocs(
      query(
        collection(db, name),
        where('visibility', '==', 'public'),
        where('review_status', '==', 'approved'),
        where('stats.updated_at', '>', since),
        orderBy('stats.updated_at', 'desc'),
        limit(LIVE_LIMIT),
      ),
    ).then((snap) => snap.docs.map((d) => ({ id: d.id, data: d.data() })))
  // One kind failing (for example while its index is still building) must not
  // hide the other, and neither may break the static list.
  const [skills, agents] = await Promise.all([
    newest('skills').catch(() => []),
    newest('agents').catch(() => []),
  ])
  const manifests = liveSkillManifests(skills)
  rememberLiveVersions(manifests)
  return {
    skills: manifests.map(skillIndexEntry),
    agents: liveAgentManifests(agents),
  }
}

/**
 * Items approved or edited since the catalog was built, read from Firestore.
 * Shared by every page, fetched at most once every two minutes per tab, and never
 * rejects: any failure leaves the static catalog as it is.
 */
export function loadLiveDelta(): Promise<LiveDelta> {
  const since = liveSince(builtAt())
  if (!since) return Promise.resolve(EMPTY_DELTA)
  if (!current || Date.now() - fetchedAt > LIVE_REFRESH_MS) {
    fetchedAt = Date.now()
    current = fetchDelta(since).catch(() => EMPTY_DELTA)
  }
  return current
}

/**
 * The live delta once it has loaded, or null while it loads. Pages paint the
 * static catalog first and merge this in when it arrives.
 */
export function useLiveDelta(enabled = true): LiveDelta | null {
  const { status } = useAuth()
  // Live data is for signed-in people only. A signed-out visitor never loads
  // Firebase code and never reads Firestore: the static copies are all they get.
  const signedIn = status === 'signed-in'
  const [delta, setDelta] = useState<LiveDelta | null>(null)
  useEffect(() => {
    if (!enabled || !signedIn) return
    let active = true
    // After first paint, so the Firestore download never delays the page.
    const timer = window.setTimeout(() => {
      loadLiveDelta().then((d) => active && setDelta(d))
    }, 0)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [enabled, signedIn])
  return status === 'signed-out' ? EMPTY_DELTA : delta
}
