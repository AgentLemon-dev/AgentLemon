import { X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { AgentDetailModal } from '@/components/detail/AgentDetailModal'
import { agentRepository } from '@/lib/agentRepository'
import { isBlockedUser, useBlockedUsers } from '@/lib/blockedUsers'
import { parseKey, type SavedKey } from '@/lib/profileSaves'
import { skillRepository } from '@/lib/skillRepository'
import { Link } from '@/router/Router'
import { publicCouncils } from '@/services/councilPublic'
import type { AgentManifest } from '@/types/agent'

interface Row {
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
 * that is not public. Reads only static files.
 */
function useRows(keys: readonly SavedKey[], extra: readonly Row[]) {
  const [data, setData] = useState<{
    agents: AgentManifest[]
    skills: Source[]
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
  const rows = useMemo(() => {
    if (!data) return null
    const found: Row[] = []
    for (const key of keys) {
      const parsed = parseKey(key)
      if (!parsed) continue
      const source = data[`${parsed.kind}s` as const].find(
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
  }, [data, keys, extra])
  return { rows, agents: data?.agents ?? [] }
}

const kindLabel = {
  agent: 'Agent',
  skill: 'Skill',
  council: 'Council',
} as const

const NONE: readonly Row[] = []

export function SavedItems({
  keys,
  onRemove,
  emptyText,
  shared = NONE,
}: {
  keys: readonly SavedKey[]
  /** Given on your own profile. Visitors cannot remove anything. */
  onRemove?: (key: SavedKey) => void
  emptyText: string
  /** Friends-only items the viewer may open, for keys not in the catalog. */
  shared?: readonly Row[]
}) {
  const { rows, agents } = useRows(keys, shared)
  // Nothing from someone the visitor has blocked.
  const blocked = useBlockedUsers()
  const [open, setOpen] = useState<string | null>(null)
  const opened = agents.find((agent) => agent.id === open) ?? null
  if (!rows) return <p role="status">Loading liked items…</p>
  const visible = rows.filter(
    (row) => !row.author || !isBlockedUser(blocked, row.author),
  )
  if (visible.length === 0)
    return (
      <p className="rounded-3xl bg-surface p-10 text-center wrap-anywhere text-fg-muted">
        {emptyText}
      </p>
    )
  return (
    <>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {visible.map((row) => (
          <li
            key={row.key}
            className="flex flex-col rounded-3xl bg-surface p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <span className="eyebrow text-accent-fg">
                {kindLabel[row.kind]}
              </span>
              {onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(row.key)}
                  aria-label={`Remove ${row.name} from Liked`}
                  className="-mr-2 -mt-2 grid size-11 place-items-center rounded-full text-fg-muted hover:bg-surface-2"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <h3 className="mt-2 break-words text-lg font-semibold">
              {row.kind === 'agent' ? (
                <button
                  type="button"
                  onClick={() => setOpen(row.id)}
                  className="text-left hover:underline"
                >
                  {row.name}
                </button>
              ) : (
                <Link
                  to={`/${row.kind}s/${encodeURIComponent(row.id)}`}
                  className="hover:underline"
                >
                  {row.name}
                </Link>
              )}
            </h3>
            <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-fg-muted">
              {row.description}
            </p>
          </li>
        ))}
      </ul>
      {opened && (
        <AgentDetailModal
          key={opened.id}
          agent={opened}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  )
}
