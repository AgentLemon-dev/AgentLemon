import type { AgentManifest } from '@/types/agent'
import type { SkillManifest } from '@/types/skill'
import type { ItemKey } from '@/types/stack'
import { copyItem } from '@/lib/stacks'

export interface CopyRequest {
  kind: 'agent' | 'skill'
  id: string
}

/**
 * Makes your own private copy (Make my version) of each public item and
 * places every copy in the given stacks. Returns the keys of the copies made.
 * Stops at the first failure; copies already made stay in My items.
 */
export async function makeCopiesInStacks(
  user: { email: string; displayName: string; avatarUrl: string | null },
  requests: readonly CopyRequest[],
  stackIds: readonly string[],
): Promise<ItemKey[]> {
  const { loadPublicManifest, copyId, withProfile } =
    await import('@/components/detail/ItemSaveActions')
  const made: ItemKey[] = []
  try {
    for (const row of requests) {
      const manifest = await loadPublicManifest(row.kind, row.id)
      const newId = copyId(manifest.id)
      await withProfile(user, async () => {
        if (row.kind === 'agent') {
          const { createAgent } = await import('@/services/agents')
          await createAgent({
            ...(manifest as AgentManifest),
            id: newId,
            visibility: 'private',
          })
        } else {
          const { createSkill } = await import('@/services/skills')
          await createSkill({
            ...(manifest as SkillManifest),
            id: newId,
            visibility: 'private',
          })
        }
      })
      made.push(`${row.kind}:${newId}` as ItemKey)
    }
  } finally {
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
