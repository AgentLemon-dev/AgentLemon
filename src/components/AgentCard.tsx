import { Eye, Star, Wrench } from 'lucide-react'
import { formatCount, formatRelativeTime } from '@/lib/format'
import type { AgentManifest } from '@/types/agent'
import { AuthorLink } from './ui'
import { ownerScopedId } from '@/lib/itemTitle'
import { VerificationBadge } from '@/components/verification/VerificationBadge'

interface AgentCardProps {
  agent: AgentManifest
  onOpen: (agent: AgentManifest) => void
}

export function AgentCard({ agent, onOpen }: AgentCardProps) {
  const toolCount = agent.tools_required.length

  return (
    <article className="card-lift group relative flex h-full flex-col rounded-3xl bg-surface p-6">
      <div className="flex items-start justify-end gap-3">
        <span className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-accent-fg">
          <Star className="size-3.5 fill-current" />
          {formatCount(agent.stats.stars)}
          <span className="sr-only"> stars</span>
        </span>
      </div>

      <h3 className="mt-4 text-lg font-semibold tracking-normal">
        {/* A real link, so search engines and new tabs can follow it. A plain
            click opens the card over the list, as before; the stretched link
            makes the whole card one click target. */}
        <a
          href={`/agents/${encodeURIComponent(agent.id)}`}
          onClick={(event) => {
            if (
              event.defaultPrevented ||
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return
            event.preventDefault()
            onOpen(agent)
          }}
          className="text-left after:absolute after:inset-0 after:rounded-3xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent-fg"
        >
          {agent.name}
        </a>
        <span className="ml-2 font-mono text-xs font-normal text-fg-muted">v{agent.version}</span>
      </h3>
      <p className="mt-0.5 break-all font-mono text-xs text-fg-muted">
        {ownerScopedId(agent.author.handle, agent.id)}
      </p>

      <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-fg-muted">
        {agent.description}
      </p>

      <ul className="mb-4 mt-4 flex flex-wrap gap-1.5" aria-label="Tags">
        {agent.tags.slice(0, 3).map((tag) => (
          <li
            key={tag}
            className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-fg-muted"
          >
            #{tag}
          </li>
        ))}
      </ul>

      <footer className="mt-auto flex items-center justify-between gap-3 border-t border-line/60 pt-4 text-xs text-fg-muted">
        <AuthorLink author={agent.author} />
        <div className="flex shrink-0 items-center gap-3">
          <span className="inline-flex items-center gap-1" title="Required tools">
            <Wrench className="size-3.5" />
            {toolCount} {toolCount === 1 ? 'tool' : 'tools'}
          </span>
          {agent.stats.views > 0 && (
            <span className="inline-flex items-center gap-1" title="Views">
              <Eye className="size-3.5" />
              {formatCount(agent.stats.views)}
            </span>
          )}
        </div>
      </footer>
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-[11px] text-fg-muted">
          Updated {formatRelativeTime(agent.stats.updated_at)}
        </p>
        {/* The review file covers public items only. A friends-only item
            that shares an id with a once-Verified entry must not borrow it. */}
        {agent.visibility === 'public' && (
          <VerificationBadge kind="agent" id={agent.id} />
        )}
      </div>
    </article>
  )
}
