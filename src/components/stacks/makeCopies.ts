import type { AgentManifest } from '@/types/agent'
import type { CouncilManifest } from '@/types/council'
import type { SkillManifest } from '@/types/skill'
import type { ItemKey } from '@/types/stack'
import type { CouncilItem } from '@/services/councilPublic'

export interface CopyRequest {
  kind: 'agent' | 'skill' | 'council'
  id: string
  name?: string
  manifest?: AgentManifest | SkillManifest
  council?: { council: CouncilManifest; items: CouncilItem[] }
}

export interface FailedCopy {
  kind: 'agent' | 'skill' | 'council'
  id: string
  name: string
}

export interface MakeCopiesResult {
  made: ItemKey[]
  failed: FailedCopy[]
}

/**
 * Makes your own private copy of each public item (Save) and
 * passes the keys of those copies to the stack assignment writer.
 * Continues past individual failures; copies already made stay in My items.
 */
export async function makePrivateCopies(
  user: { email: string; displayName: string; avatarUrl: string | null },
  requests: readonly CopyRequest[],
  onMade: (keys: readonly ItemKey[]) => Promise<void>,
  copyOne?: (row: CopyRequest) => Promise<string>,
): Promise<MakeCopiesResult> {
  let runOne = copyOne
  if (!runOne) {
    const { withProfile } = await import('@/components/detail/ItemSaveActions')
    const { loadPublicManifest, saveCouncil, saveItem } =
      await import('@/services/saveCopy')
    runOne = async (row: CopyRequest) => {
      const { kind, id } = row
      let save: () => Promise<string>
      if (kind === 'council')
        save = () => saveCouncil(id, undefined, row.council)
      else {
        const manifest = row.manifest ?? (await loadPublicManifest(kind, id))
        save = () => saveItem(kind, manifest)
      }
      const { result } = await withProfile(user, save)
      return result
    }
  }
  const made: ItemKey[] = []
  const failed: FailedCopy[] = []
  try {
    for (const row of requests) {
      try {
        const result = await runOne(row)
        made.push(`${row.kind}:${result}` as ItemKey)
      } catch {
        failed.push({
          kind: row.kind,
          id: row.id,
          name: row.name || row.id,
        })
      }
    }
  } finally {
    if (made.length > 0) await onMade(made)
  }
  return { made, failed }
}
