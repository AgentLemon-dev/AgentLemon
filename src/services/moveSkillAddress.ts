import { itemKey, renameItem } from '@/lib/stacks'
import { renameWorkItem, workItemKey } from '@/lib/workCategories'
import type { ItemRef } from '@/types/skill'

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
  if (from === to) return { deleted: false }
  const now = new Date()
  const [{ stackStore, workCategoryStore }, councils, skills] =
    await Promise.all([
      import('@/services/stackStore'),
      import('@/services/councilStore'),
      import('@/services/skills'),
    ])
  const keep = (why: string): MoveResult => ({
    deleted: false,
    note: `${why} The old copy (${from}) stays in My items; delete it there when you are ready.`,
  })
  try {
    const store = await stackStore()
    const { doc } = await store.load()
    if (doc)
      await store.change((current) =>
        renameItem(current, itemKey('skill', from), itemKey('skill', to), now),
      )
    await (
      await workCategoryStore()
    ).change((current) =>
      renameWorkItem(
        current,
        workItemKey('skill', from),
        workItemKey('skill', to),
        now,
      ),
    )
  } catch {
    return keep('Its stack and category places could not be moved.')
  }
  const oldRef: ItemRef = { kind: 'skill', id: from, version }
  try {
    const uses = await councils.findCouncilUses(oldRef)
    if (uses.public.length)
      return keep('A public council still uses the old address.')
    if (uses.owner.length)
      await councils.replaceCouncilMembers(uses.owner, oldRef, {
        kind: 'skill',
        id: to,
        version,
      })
  } catch {
    return keep('Your councils that use it could not be updated.')
  }
  try {
    await skills.deleteSkill(from)
    return { deleted: true }
  } catch {
    return keep('The old address could not be deleted.')
  }
}
