import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import {
  EMPTY_DELTA,
  LIVE_LIMIT,
  LIVE_REFRESH_MS,
  liveSince,
  mergeLive,
  newerThanStatic,
  liveUntil,
  skillIndexEntry,
  type LiveDelta,
} from './liveMerge'
import { liveVersion, rememberLiveVersions } from './liveVersions'

declare const __CATALOG_BUILT_AT__: string | undefined

/** When this build read the catalog; unset outside a real build. */
export function builtAt(): string | undefined {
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
  const readAt = Date.now()
  const until = liveUntil()
  const newest = (name: 'skills' | 'agents') =>
    query(
      collection(db, name),
      where('visibility', '==', 'public'),
      where('review_status', '==', 'approved'),
      where('stats.updated_at', '>', since),
      // The author's browser writes this date. Far-future dates must not take
      // every place and hide real new items.
      where('stats.updated_at', '<=', until),
      orderBy('stats.updated_at', 'desc'),
      limit(LIVE_LIMIT),
    )
  // Always the real list: a count would miss an item rejected while another
  // was published, and an edit. An empty answer still costs one read.
  const read = async (name: 'skills' | 'agents') => {
    const snap = await getDocs(newest(name))
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }))
  }
  // One kind failing (for example while its index is still building) must not
  // hide the other, and neither may break the static list.
  const [skills, agents] = await Promise.all([
    read('skills').catch(() => []),
    read('agents').catch(() => []),
  ])
  const manifests = liveSkillManifests(skills)
  rememberLiveVersions(manifests)
  const delta = {
    skills: manifests.map(skillIndexEntry),
    agents: liveAgentManifests(agents),
    readAt,
  }
  await markUnchecked(delta)
  return delta
}

/** New or edited text is not covered by the review file yet: show Pending. */
async function markUnchecked(delta: LiveDelta): Promise<void> {
  const [{ skillRepository }, { agentRepository }, { markPending }, paths] =
    await Promise.all([
      import('./skillRepository'),
      import('./agentRepository'),
      import('./verification'),
      import('./skillSchema'),
    ])
  const [index, agents] = await Promise.all([
    skillRepository.listSkills(),
    agentRepository.listAgents(),
  ])
  const base = index.state === 'ready' ? index.skills : []
  const changed = new Set(newerThanStatic(delta.skills, base))
  // Same version and same list of files: the file text itself may still differ
  // (a size-neutral edit), so read the published copy and compare.
  await Promise.all(
    delta.skills
      .filter((s) => !changed.has(s.id) && base.some((b) => b.id === s.id))
      .map(async (s) => {
        const fresh = liveVersion(s.id, s.version)
        try {
          const response = await fetch(
            `/${paths.skillVersionPath(s.id, s.version)}`,
          )
          const published = (await response.json()) as {
            files?: { path: string; content: string }[]
          }
          const same =
            response.ok &&
            fresh &&
            stableFiles(published.files) === stableFiles(fresh.files)
          if (!same) changed.add(s.id)
        } catch {
          changed.add(s.id)
        }
      }),
  )
  markPending('skill', [...changed])
  markPending('agent', newerThanStatic(delta.agents, agents))
}

function stableFiles(
  files: readonly { path: string; content: string }[] | undefined,
): string {
  return JSON.stringify(
    [...(files ?? [])]
      .map((f) => [f.path, f.content])
      .sort((a, b) => (a[0] < b[0] ? -1 : 1)),
  )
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
 * The static list with newer and newly approved items laid over it, for callers
 * that are not React pages (the bell). Signed-in callers only.
 */
export async function latest<K extends 'skills' | 'agents'>(
  kind: K,
  base: readonly LiveDelta[K][number][],
): Promise<LiveDelta[K][number][]> {
  const delta = await loadLiveDelta()
  return mergeLive<LiveDelta[K][number]>(base, delta[kind])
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
    const load = () => loadLiveDelta().then((d) => active && setDelta(d))
    // A tab nobody is looking at reads nothing until it is shown.
    const onShow = () => {
      if (document.hidden) return
      document.removeEventListener('visibilitychange', onShow)
      load()
    }
    const timer = window.setTimeout(() => {
      if (document.hidden) document.addEventListener('visibilitychange', onShow)
      else load()
    }, 0)
    return () => {
      active = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [enabled, signedIn])
  return status === 'signed-out' ? EMPTY_DELTA : delta
}
