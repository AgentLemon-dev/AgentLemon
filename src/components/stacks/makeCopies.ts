import type { AgentManifest } from '@/types/agent'
import type { CouncilManifest } from '@/types/council'
import type { SkillManifest } from '@/types/skill'
import type { ItemKey } from '@/types/stack'
import type { CouncilItem } from '@/services/councilPublic'

export interface CopyRequest {
  kind: 'agent' | 'skill' | 'council'
  id: string
  manifest?: AgentManifest | SkillManifest
  council?: { council: CouncilManifest; items: CouncilItem[] }
}

/**
 * Makes your own private copy of each public item (Save) and
 * passes the keys of those copies to the stack assignment writer.
 * Stops at the first failure; copies already made stay in My items.
 */
export async function makePrivateCopies(
  user: { email: string; displayName: string; avatarUrl: string | null },
  requests: readonly CopyRequest[],
  onMade: (keys: readonly ItemKey[]) => Promise<void>,
): Promise<ItemKey[]> {
  const { withProfile } = await import('@/components/detail/ItemSaveActions')
  const { loadPublicManifest, saveCouncil, saveItem } =
    await import('@/services/saveCopy')
  const made: ItemKey[] = []
  try {
    for (const row of requests) {
      const { kind, id } = row
      let save: () => Promise<string>
      if (kind === 'council')
        save = () => saveCouncil(id, undefined, row.council)
      else {
        const manifest = row.manifest ?? (await loadPublicManifest(kind, id))
        save = () => saveItem(kind, manifest)
      }
      const { result } = await withProfile(user, save)
      made.push(`${row.kind}:${result}` as ItemKey)
    }
  } finally {
    if (made.length > 0) await onMade(made)
  }
  return made
}
