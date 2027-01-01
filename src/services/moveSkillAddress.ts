import { itemKey, renameItem } from '@/lib/stacks'
import { renameWorkItem, workItemKey } from '@/lib/workCategories'
import type { ItemRef } from '@/types/skill'
import type { AddressKind } from '@/lib/reservedIds'

export interface MoveResult {
  /** The old address was deleted. */
  deleted: boolean
  /** Said to the author when something stayed behind. */
  note?: string
}

/**
 * After a skill was saved under its new web address (a private skill claiming
 * its public one, or one moving off a sample's address): its stack places,
 * its category and the author's own councils follow it, then the old address
 * is deleted. Anything that fails leaves the old copy and says so.
 */
export async function moveSkillAddress(
  from: string,
  to: string,
  version: string,
): Promise<MoveResult> {
  return moveItemAddress('skill', from, to, version)
}

/** The same move for any kind of item. */
export async function moveItemAddress(
  kind: AddressKind,
  from: string,
  to: string,
  version: string,
): Promise<MoveResult> {
  if (from === to) return { deleted: false }
  const now = new Date()
  const [{ stackStore, workCategoryStore }, councils] = await Promise.all([
    import('@/services/stackStore'),
    import('@/services/councilStore'),
  ])
  const remove = async (id: string) => {
    if (kind === 'skill')
      await (await import('@/services/skills')).deleteSkill(id)
    else if (kind === 'agent')
      await (await import('@/services/agents')).deleteAgent(id)
    else await (await councils.councilStore()).delete(id)
  }
  const keep = (why: string): MoveResult => ({
    deleted: false,
    note: `${why} The old copy (${from}) stays in My items; delete it there when you are ready.`,
  })
  // First, so the lock and the notices are never left behind.
  try {
    await (await import('@/services/copyLocks')).moveCopyRecord(kind, from, to)
  } catch {
    return keep('Its record of where it was saved from could not be moved.')
  }
  try {
    const store = await stackStore()
    const { doc } = await store.load()
    if (doc)
      await store.change((current) =>
        renameItem(current, itemKey(kind, from), itemKey(kind, to), now),
      )
    await (
      await workCategoryStore()
    ).change((current) =>
      renameWorkItem(
        current,
        workItemKey(kind, from),
        workItemKey(kind, to),
        now,
      ),
    )
  } catch {
    return keep('Its stack and category places could not be moved.')
  }
  if (kind !== 'council') {
    const oldRef = { kind, id: from, version } satisfies ItemRef
    try {
      const uses = await councils.findCouncilUses(oldRef)
      if (uses.public.length)
        return keep('A public council still uses the old address.')
      if (uses.owner.length) {
        const { staged } = await councils.replaceCouncilMembers(
          uses.owner,
          oldRef,
          { ...oldRef, id: to },
        )
        if (staged.length)
          return keep('A council’s new member address is still under review.')
      }
    } catch {
      return keep('Your councils that use it could not be updated.')
    }
  }
  try {
    await remove(from)
    return { deleted: true }
  } catch {
    return keep('The old address could not be deleted.')
  }
}
