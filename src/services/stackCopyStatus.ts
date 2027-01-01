import {
  resolveLiveStatus,
  type LiveRecordRead,
  type ResolvedItemStatus,
  type VerificationSnapshot,
} from '@/lib/copyStack'
import { readPulled } from '@/lib/pulled'
import { loadVerification } from '@/lib/verification'
import type { WorkItemKind } from '@/lib/workCategories'
import type { AgentManifest, AgentRecord } from '@/types/agent'
import type { CouncilManifest, CouncilRecord } from '@/types/council'
import type { SkillManifest, SkillRecord } from '@/types/skill'
import type { CouncilItem } from './councilPublic'

export interface CheckedStackItem {
  kind: WorkItemKind
  id: string
  result: ResolvedItemStatus
  manifest?: AgentManifest | SkillManifest
  council?: { council: CouncilManifest; items: CouncilItem[] }
}

export interface LiveCheckContext {
  pulled: ReadonlySet<string> | null
  verification: VerificationSnapshot | null
  staticNames: ReadonlyMap<string, string>
}

function isPermissionDenied(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'permission-denied'
  )
}

export async function loadLiveCheckContext(): Promise<LiveCheckContext> {
  const [
    { getFirebaseServices },
    { doc, getDocFromServer },
    { loadCatalog },
    { publicCouncils },
    verification,
  ] = await Promise.all([
    import('@/lib/firebase'),
    import('firebase/firestore'),
    import('@/lib/publicCatalog'),
    import('./councilPublic'),
    loadVerification(Date.now(), true),
  ])
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()

  const [pulled, catalog, councils] = await Promise.all([
    getDocFromServer(doc(db, 'pulled_items', 'current'))
      .then((snap) => readPulled(snap.data()))
      .catch(() => null),
    loadCatalog().catch(() => new Map<string, { name: string }>()),
    publicCouncils.list().catch(() => []),
  ])

  const staticNames = new Map<string, string>()
  for (const [key, entry] of catalog) staticNames.set(key, entry.name)
  for (const c of councils) staticNames.set(`council:${c.id}`, c.name)

  return { pulled, verification, staticNames }
}

async function readLiveDoc(
  kind: WorkItemKind,
  id: string,
): Promise<{ read: LiveRecordRead }> {
  const [{ getFirebaseServices }, { doc, getDocFromServer }] =
    await Promise.all([import('@/lib/firebase'), import('firebase/firestore')])
  const { db } = getFirebaseServices()
  const collectionName =
    kind === 'agent' ? 'agents' : kind === 'skill' ? 'skills' : 'councils'
  try {
    const snap = await getDocFromServer(doc(db, collectionName, id))
    if (!snap.exists()) return { read: { kind: 'missing' } }
    const data = snap.data()
    if (kind === 'agent') {
      const record = data as AgentRecord
      return {
        read: {
          kind: 'ok',
          visibility: record.visibility ?? 'private',
          review_status: record.review_status,
          name: record.name,
        },
      }
    }
    if (kind === 'skill') {
      const record = data as SkillRecord
      return {
        read: {
          kind: 'ok',
          visibility: record.visibility,
          review_status: record.review_status,
          name: record.title || record.name,
        },
      }
    }
    const record = data as CouncilRecord
    return {
      read: {
        kind: 'ok',
        visibility: record.visibility,
        review_status: record.review_status,
        name: record.name,
        members: record.members.map(({ ref }) => ({
          kind: ref.kind,
          id: ref.id,
        })),
      },
    }
  } catch (error) {
    if (isPermissionDenied(error)) return { read: { kind: 'denied' } }
    return { read: { kind: 'error' } }
  }
}

// Only the published files hold the text the verdict covers. The live record
// can be newer, so it is never copied in their place.
async function loadVerifiedManifest(
  kind: 'agent' | 'skill',
  id: string,
): Promise<AgentManifest | SkillManifest | undefined> {
  try {
    const { loadPublicManifest } = await import('./saveCopy')
    return await loadPublicManifest(kind, id)
  } catch {
    return undefined
  }
}

async function loadVerifiedCouncil(
  id: string,
): Promise<{ council: CouncilManifest; items: CouncilItem[] } | undefined> {
  try {
    const { publicCouncils } = await import('./councilPublic')
    return await publicCouncils.get(id)
  } catch {
    return undefined
  }
}

/** Verified, but its published text cannot be read yet: it keeps waiting. */
const stillWaiting = (name: string): ResolvedItemStatus => ({
  status: 'pending',
  name,
  seenPublic: true,
})

export async function checkLiveItemStatus(
  kind: WorkItemKind,
  id: string,
  options: {
    inStackPending: boolean
    seenPublicBefore: boolean
    context: LiveCheckContext
  },
): Promise<CheckedStackItem> {
  const { inStackPending, seenPublicBefore, context } = options
  const key = `${kind}:${id}`
  const staticName = context.staticNames.get(key) ?? null
  const { read } = await readLiveDoc(kind, id)

  if (kind !== 'council' || read.kind !== 'ok' || !read.members) {
    const result = resolveLiveStatus({
      kind,
      id,
      inStackPending,
      seenPublicBefore,
      pulled: context.pulled,
      verification: context.verification,
      live: read,
      staticName,
    })
    if (result.status === 'verified' && kind !== 'council') {
      const manifest = await loadVerifiedManifest(kind, id)
      return manifest
        ? { kind, id, result, manifest }
        : { kind, id, result: stillWaiting(result.name) }
    }
    return { kind, id, result }
  }

  const memberReads = await Promise.all(
    read.members.map(async (member) => {
      const mKey = `${member.kind}:${member.id}`
      const mRead = await readLiveDoc(member.kind, member.id)
      const mStatus = resolveLiveStatus({
        kind: member.kind,
        id: member.id,
        inStackPending,
        seenPublicBefore,
        pulled: context.pulled,
        verification: context.verification,
        live: mRead.read,
        staticName: context.staticNames.get(mKey) ?? null,
      })
      return mStatus
    }),
  )

  const result = resolveLiveStatus({
    kind,
    id,
    inStackPending,
    seenPublicBefore,
    pulled: context.pulled,
    verification: context.verification,
    live: read,
    staticName,
    memberStatuses: memberReads,
  })

  if (result.status === 'verified') {
    const council = await loadVerifiedCouncil(id)
    return council
      ? { kind, id, result, council }
      : { kind, id, result: stillWaiting(result.name) }
  }

  return { kind, id, result }
}
