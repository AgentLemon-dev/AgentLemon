import type { ItemKey } from '@/types/stack'
import { copyItem } from '@/lib/stacks'

export interface CopyRequest {
  kind: 'agent' | 'skill' | 'council'
  id: string
}

/**
 * Makes your own private copy of each public item (Save) and
 * places every copy in the given stacks. Returns the keys of the copies made.
 * Stops at the first failure; copies already made stay in My items.
 */
export async function makeCopiesInStacks(
  user: { email: string; displayName: string; avatarUrl: string | null },
  requests: readonly CopyRequest[],
  stackIds: readonly string[],
  onMade?: (keys: readonly ItemKey[]) => Promise<void>,
): Promise<ItemKey[]> {
  const { withProfile } = await import('@/components/detail/ItemSaveActions')
  const { loadPublicManifest, saveCouncil, saveItem } =
    await import('@/services/saveCopy')
  const made: ItemKey[] = []
  try {
    for (const row of requests) {
      const { kind, id } = row
      let save: () => Promise<string>
      if (kind === 'council') save = () => saveCouncil(id)
      else {
        const manifest = await loadPublicManifest(kind, id)
        save = () => saveItem(kind, manifest)
      }
      const { result } = await withProfile(user, save)
      made.push(`${row.kind}:${result}` as ItemKey)
    }
  } finally {
    if (made.length > 0) await onMade?.(made)
    if (made.length > 0 && stackIds.length > 0) {
      const { stackStore } = await import('@/services/stackStore')
      await (
        await stackStore()
      ).change((current) =>
        made.reduce(
          (acc, key) =>
            stackIds.reduce(
              (inner, id) => copyItem(inner, key, id, new Date()),
              acc,
            ),
          current,
        ),
      )
    }
  }
  return made
}
