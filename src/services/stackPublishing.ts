import { requireShareable } from '@/lib/publishingPrivacy'
import { publishNotes } from '@/lib/publishNotes'
import { validateAgentRecord } from '@/lib/validateManifest'
import { validateSkillRecord } from '@/lib/skillSchema'
import { validateCouncilRecord } from '@/lib/councilSchema'
import { parseKey } from '@/lib/profileSaves'
import { workItemKey, type WorkItemKey } from '@/lib/workCategories'
import type { AgentRecord } from '@/types/agent'
import type { CouncilRecord } from '@/types/council'
import type { AddressKind } from '@/lib/reservedIds'
import type { SkillRecord } from '@/types/skill'
import { createAgent, getAgentRecord, setAgentVisibility } from './agents'
import { createSkill, getSkillRecord, setSkillVisibility } from './skills'
import { councilStore } from './councilStore'
import { assertUnlocked, createCopyAtAddress } from './copyLocks'
import { moveItemAddress } from './moveSkillAddress'

type PublishRecord = (AgentRecord | SkillRecord | CouncilRecord) & {
  visibility: 'private' | 'friends' | 'public'
}
export type PublishEntry = { key: WorkItemKey; record: PublishRecord }
export type ReviewedEntry = PublishEntry & { reviewed: PublishRecord }

export const publishItemName = (record: PublishRecord) =>
  ('files' in record && record.title) || record.name

export const needsPublishing = (record: PublishRecord) =>
  record.visibility !== 'public' || record.review_status === 'rejected'

async function getRecord(key: WorkItemKey): Promise<PublishRecord | null> {
  const entry = parseKey(key)
  if (!entry) return null
  if (entry.kind === 'agent') return getAgentRecord(entry.id)
  if (entry.kind === 'skill') return getSkillRecord(entry.id)
  return (await councilStore()).get(entry.id)
}

/** Expand the roster before showing the confirmation. A private member may live in another stack. */
export async function stackPublishPlan(
  keys: readonly WorkItemKey[],
  owner: string,
) {
  const checked = new Set<WorkItemKey>()
  const entries: PublishEntry[] = []
  async function visit(key: WorkItemKey, pinnedVersion?: string) {
    const record = await getRecord(key)
    if (!record)
      throw new Error(`Cannot open ${key.split(':')[1]} to check sharing.`)
    if (
      pinnedVersion &&
      pinnedVersion !== record.version &&
      needsPublishing(record)
    )
      throw new Error(
        `Update the council’s pin for ${publishItemName(record)} before sharing.`,
      )
    if (checked.has(key)) return
    checked.add(key)
    if ('members' in record) {
      for (const { ref } of record.members)
        await visit(workItemKey(ref.kind, ref.id), ref.version)
    }
    if (!needsPublishing(record)) return
    if (record.owner_uid !== owner)
      throw new Error(
        `${publishItemName(record)} needs to be made public by its owner before the stack can be shared.`,
      )
    entries.push({ key, record })
  }
  for (const key of keys) await visit(key)
  return entries.sort(
    (a, b) => Number('members' in a.record) - Number('members' in b.record),
  )
}

function validateReviewed(item: PublishRecord) {
  requireShareable(item)
  if (publishNotes(item).blocks.length)
    throw new Error('Remove the blocked content before sharing.')
  if ('members' in item) {
    if (!validateCouncilRecord(item).ok)
      throw new Error('This council could not be validated for publishing.')
  } else if ('files' in item) {
    if (!validateSkillRecord(item).ok)
      throw new Error('This skill could not be validated for publishing.')
  } else validateAgentRecord(item)
}

async function isUsed(kind: AddressKind, id: string) {
  const [{ getFirebaseServices }, { addressUsed }] = await Promise.all([
    import('@/lib/firebase'),
    import('./addressUsed'),
  ])
  return addressUsed(getFirebaseServices().db, kind, id)
}

export async function verifyStackPublish(entries: readonly ReviewedEntry[]) {
  for (const entry of entries) {
    try {
      validateReviewed(entry.reviewed)
      const current = await getRecord(entry.key)
      if (!current || JSON.stringify(current) !== JSON.stringify(entry.record))
        throw new Error(
          'It changed while you were reviewing. Review the current version before publishing.',
        )
      const kind = parseKey(entry.key)!.kind
      await assertUnlocked(kind, entry.record.id)
      // Before anything is written, so a used address changes nothing.
      if (
        entry.reviewed.id !== entry.record.id &&
        (await isUsed(kind, entry.reviewed.id))
      )
        throw new Error('Its chosen web address is now taken.')
    } catch (error) {
      throw new Error(
        `${publishItemName(entry.record)} stopped sharing. ${error instanceof Error ? error.message : ''}`,
        { cause: error },
      )
    }
  }
}

/** Same visibility writers, copy locks, address moves and moderation queue as the single-item screens. */
export async function publishStackItem(
  entry: ReviewedEntry,
  replacements: ReadonlyMap<WorkItemKey, WorkItemKey>,
  submitted: (key: WorkItemKey) => void,
) {
  const { record, reviewed } = entry
  const kind = parseKey(entry.key)!.kind
  const moving = reviewed.id !== record.id
  if ('members' in record && 'members' in reviewed) {
    const store = await councilStore()
    const replaceMember = (member: CouncilRecord['members'][number]) => {
      const replacement = replacements.get(
        workItemKey(member.ref.kind, member.ref.id),
      )
      return replacement
        ? { ...member, ref: { ...member.ref, id: parseKey(replacement)!.id } }
        : member
    }
    const candidate = {
      ...reviewed,
      members: reviewed.members.map(replaceMember),
    }
    const live = await store.get(record.id)
    if (!live) throw new Error('The council is no longer available.')
    const expected = { ...record, members: record.members.map(replaceMember) }
    if (
      JSON.stringify(live) !== JSON.stringify(record) &&
      JSON.stringify({ ...live, stats: expected.stats }) !==
        JSON.stringify(expected)
    )
      throw new Error('The council changed after its review.')
    if (moving) {
      await createCopyAtAddress('council', record.id, candidate.id, () =>
        store.create({ ...candidate, visibility: 'private' }),
      )
      const created = await store.get(candidate.id)
      if (!created)
        throw new Error('Could not reopen the council at its new address.')
      await store.setVisibility(candidate.id, 'public', {
        ...candidate,
        stats: created.stats,
      })
    } else {
      await store.setVisibility(record.id, 'public', {
        ...candidate,
        stats: live.stats,
      })
    }
  } else if ('files' in reviewed) {
    if (moving)
      await createCopyAtAddress('skill', record.id, reviewed.id, () =>
        createSkill(reviewed),
      )
    else await setSkillVisibility(record.id, 'public', reviewed)
  } else if ('prompt_blueprint' in reviewed) {
    if (moving)
      await createCopyAtAddress('agent', record.id, reviewed.id, () =>
        createAgent(reviewed),
      )
    else await setAgentVisibility(record.id, 'public', reviewed)
  }
  const key = workItemKey(kind, reviewed.id)
  submitted(key)
  if (moving) {
    const moved = await moveItemAddress(
      kind,
      record.id,
      reviewed.id,
      reviewed.version,
    )
    if (!moved.deleted)
      throw new Error(moved.note ?? 'The old web address could not be moved.')
  }
}
