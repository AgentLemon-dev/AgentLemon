import { X } from 'lucide-react'
import { useState } from 'react'
import { AgentDetailModal } from '@/components/detail/AgentDetailModal'
import { parseKey, type SavedKey } from '@/lib/profileSaves'
import { Link } from '@/router/Router'
import { useVisibleLiked, type Row } from './likedRows'

const kindLabel = {
  agent: 'Agent',
  skill: 'Skill',
  council: 'Council',
} as const

export function SavedItems({
  keys,
  onRemove,
  emptyText,
  shared,
  pending = [],
}: {
  keys: readonly SavedKey[]
  /** Given on your own profile. Visitors cannot remove anything. */
  onRemove?: (key: SavedKey) => void
  emptyText: string
  /** Friends-only items the viewer may open, for keys not in the catalog. */
  shared?: readonly Row[]
  pending?: readonly SavedKey[]
}) {
  const { rows: visible, agents } = useVisibleLiked(keys, shared)
  const [open, setOpen] = useState<string | null>(null)
  const opened = agents.find((agent) => agent.id === open) ?? null
  if (!visible) return <p role="status">Loading liked items…</p>
  const waiting = pending.filter(
    (key) => !visible.some((row) => row.key === key),
  )
  if (visible.length === 0 && waiting.length === 0)
    return (
      <p className="rounded-3xl bg-surface p-10 text-center wrap-anywhere text-fg-muted">
        {emptyText}
      </p>
    )
  return (
    <>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {waiting.map((key) => (
          <li key={key} className="rounded-3xl bg-surface p-5">
            <h3 className="break-words font-semibold">{parseKey(key)?.id}</h3>
            <p className="mt-2 text-sm text-fg-muted">Pending verification</p>
          </li>
        ))}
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
