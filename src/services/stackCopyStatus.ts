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

function stripAgent(record: AgentRecord): AgentManifest {
  const {
    owner_uid: _owner,
    review_status: _review,
    shared_with: _shared,
    saved_from_chat: _chat,
    ...manifest
  } = record
  void _owner
  void _review
  void _shared
  void _chat
  return manifest
}

function stripSkill(record: SkillRecord): SkillManifest {
  const {
    owner_uid: _owner,
    review_status: _review,
    saved_from_chat: _chat,
    ...manifest
  } = record
  void _owner
  void _review
  void _chat
  return manifest
}

function stripCouncil(record: CouncilRecord): CouncilManifest {
  const {
    owner_uid: _owner,
    review_status: _review,
    saved_from_chat: _chat,
    ...manifest
  } = record
  void _owner
  void _review
  void _chat
  return manifest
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
): Promise<{
  read: LiveRecordRead
  manifest?: AgentManifest | SkillManifest
  council?: CouncilManifest
}> {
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
        manifest: stripAgent(record),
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
        manifest: stripSkill(record),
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
      council: stripCouncil(record),
    }
  } catch (error) {
    if (isPermissionDenied(error)) return { read: { kind: 'denied' } }
    return { read: { kind: 'error' } }
  }
}

async function loadVerifiedManifest(
  kind: 'agent' | 'skill',
  id: string,
  fallback?: AgentManifest | SkillManifest,
): Promise<AgentManifest | SkillManifest | undefined> {
  try {
    const { loadPublicManifest } = await import('./saveCopy')
    return await loadPublicManifest(kind, id)
  } catch {
    return fallback
  }
}

async function loadVerifiedCouncil(
  id: string,
  liveCouncil: CouncilManifest,
  memberManifests: readonly CouncilItem[],
): Promise<{ council: CouncilManifest; items: CouncilItem[] }> {
  try {
    const { publicCouncils } = await import('./councilPublic')
    return await publicCouncils.get(id)
  } catch {
    return { council: liveCouncil, items: [...memberManifests] }
  }
}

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
  const { read, manifest, council } = await readLiveDoc(kind, id)

  if (kind !== 'council' || read.kind !== 'ok' || !read.members || !council) {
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
      const verified = await loadVerifiedManifest(kind, id, manifest)
      return {
        kind,
        id,
        result,
        manifest: verified,
      }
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
      return {
        member,
        status: mStatus,
        manifest: mRead.manifest,
      }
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
    memberStatuses: memberReads.map((m) => m.status),
  })

  if (result.status === 'verified') {
    const memberItems: CouncilItem[] = []
    for (const entry of memberReads) {
      const loaded = await loadVerifiedManifest(
        entry.member.kind,
        entry.member.id,
        entry.manifest,
      )
      if (!loaded) return { kind, id, result: { status: 'unknown' } }
      memberItems.push(
        entry.member.kind === 'agent'
          ? { kind: 'agent', item: loaded as AgentManifest }
          : { kind: 'skill', item: loaded as SkillManifest },
      )
    }
    const verifiedCouncil = await loadVerifiedCouncil(id, council, memberItems)
    return { kind, id, result, council: verifiedCouncil }
  }

  return { kind, id, result }
}
