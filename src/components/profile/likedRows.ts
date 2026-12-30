import { useEffect, useMemo, useState } from 'react'
import { agentRepository } from '@/lib/agentRepository'
import { isBlockedUser, useBlockedUsers } from '@/lib/blockedUsers'
import { useLiveDelta } from '@/lib/liveCatalog'
import { mergeLive } from '@/lib/liveMerge'
import { usePulled } from '@/lib/pulledList'
import { parseKey, type SavedKey } from '@/lib/profileSaves'
import { skillRepository } from '@/lib/skillRepository'
import { publicCouncils } from '@/services/councilPublic'
import type { AgentManifest } from '@/types/agent'
import type { SkillIndexEntry } from '@/types/skill'

export interface Row {
  key: SavedKey
  kind: 'agent' | 'skill' | 'council'
  id: string
  name: string
  description: string
  author?: { uid?: string; handle: string }
}

type Source = Pick<Row, 'id' | 'name' | 'description' | 'author'>

/**
 * Resolves Liked keys against the public catalog files. An item that is no
 * longer public simply drops out, so the tab never shows or links to anything
 * that is not public. Signed-in viewers also see newer versions, and lose
 * items removed as harmful, without waiting for a rebuild.
 */
function useRows(keys: readonly SavedKey[], extra: readonly Row[]) {
  const [data, setData] = useState<{
    agents: AgentManifest[]
    skills: SkillIndexEntry[]
    councils: Source[]
  } | null>(null)
  useEffect(() => {
    let live = true
    Promise.all([
      agentRepository.listAgents().catch(() => []),
      skillRepository
        .listSkills()
        .then((r) => r.skills)
        .catch(() => []),
      publicCouncils.list().catch(() => []),
    ]).then(([agents, skills, councils]) => {
      if (live) setData({ agents, skills, councils })
    })
    return () => {
      live = false
    }
  }, [])
  const live = useLiveDelta(data !== null)
  const pulled = usePulled()
  const agents = useMemo(
    () => mergeLive(data?.agents ?? [], live?.agents),
    [data, live],
  )
  const rows = useMemo(() => {
    if (!data) return null
    const lists = {
      agents,
      skills: mergeLive(data.skills, live?.skills),
      councils: data.councils,
    }
    const found: Row[] = []
    for (const key of keys) {
      const parsed = parseKey(key)
      if (!parsed || pulled.has(key)) continue
      const source = (lists[`${parsed.kind}s` as const] as Source[]).find(
        (item) => item.id === parsed.id,
      )
      if (source)
        found.push({
          key,
          ...parsed,
          name: source.name,
          description: source.description,
          author: source.author,
        })
      else {
        const shared = extra.find((row) => row.key === key)
        if (shared) found.push(shared)
      }
    }
    return found
  }, [data, agents, live, pulled, keys, extra])
  return { rows, agents }
}

const NONE: readonly Row[] = []

/**
 * The liked items a viewer actually sees: still public, and nothing from
 * someone they have blocked. `rows` is null while loading.
 */
export function useVisibleLiked(
  keys: readonly SavedKey[],
  shared: readonly Row[] = NONE,
) {
  const { rows, agents } = useRows(keys, shared)
  const blocked = useBlockedUsers()
  const visible = useMemo(
    () =>
      rows?.filter(
        (row) => !row.author || !isBlockedUser(blocked, row.author),
      ) ?? null,
    [rows, blocked],
  )
  return { rows: visible, agents }
}
