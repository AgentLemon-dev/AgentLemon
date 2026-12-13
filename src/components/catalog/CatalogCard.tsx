import type { ReactNode } from 'react'
import { Link } from '@/router/Router'
import { VerificationBadge } from '@/components/verification/VerificationBadge'

export function CatalogCard({
  kind,
  item,
  tags = item.tags,
  footer,
  children,
}: {
  kind: 'skill' | 'council'
  item: {
    id: string
    name: string
    version: string
    description: string
    tags: string[]
  }
  tags?: string[]
  footer: ReactNode
  children?: ReactNode
}) {
  return (
    <article className="card-lift group relative flex h-full flex-col rounded-3xl bg-surface p-6">
      <div className="flex items-start justify-between gap-3">
        <span className="eyebrow text-accent-fg">{kind}</span>
        <span className="flex items-center gap-2">
          <VerificationBadge kind={kind} id={item.id} />
          <span className="font-mono text-xs text-fg-muted">
            v{item.version}
          </span>
        </span>
      </div>

      <h3 className="mt-4 break-words text-lg font-semibold tracking-normal">
        {/* The stretched link makes the whole card one click target. */}
        <Link
          to={`/${kind}s/${encodeURIComponent(item.id)}`}
          className="text-left after:absolute after:inset-0 after:rounded-3xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-accent-fg"
        >
          {item.name}
        </Link>
      </h3>

      <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-fg-muted">
        {item.description}
      </p>

      <ul className="mb-4 mt-4 flex flex-wrap gap-1.5" aria-label="Tags">
        {tags.map((tag) => (
          <li
            key={tag}
            className="rounded-2xl bg-surface-2 px-3 py-1 text-xs text-fg-muted"
          >
            #{tag}
          </li>
        ))}
      </ul>

      <footer className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-4 text-xs text-fg-muted">
        {footer}
      </footer>
      {children}
    </article>
  )
}
