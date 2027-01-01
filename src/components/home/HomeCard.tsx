import { ThumbsUp } from 'lucide-react'
import { displayAuthorHandle } from '@/lib/authorBranding'
import { formatCount } from '@/lib/format'
import type { HomeItem, HomeItemKind } from '@/lib/homeFeed'
import { Link } from '@/router/Router'
import { cn } from '../ui'

const KIND_LABEL = { agent: 'Agent', skill: 'Skill', council: 'Council' }

/** The skill dot (the theme's skill color) with a rim, so it shows on light pages. */
function SkillDot({ size }: { size: string }) {
  return (
    <span
      className={cn(
        'box-border shrink-0 rounded-full border-[1.5px] border-[var(--lm-dot-skill-rim)] bg-[var(--lm-skill)]',
        size,
      )}
    />
  )
}

function AgentDot({ size, overlap }: { size: string; overlap?: string }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full bg-[var(--lm-dot-agent)]',
        size,
        overlap,
      )}
    />
  )
}

/**
 * The kind marker: agents purple, skills lemon, councils both (a council is
 * built from skills and agents). Decorative; the kind is also written out.
 */
export function KindDots({
  kind,
  large = false,
}: {
  kind: HomeItemKind
  /** 10px dots for the Explore pills; cards use 8px. */
  large?: boolean
}) {
  const size = large ? 'size-2.5' : 'size-2'
  const overlap = large ? '-ml-[3px]' : '-ml-0.5'
  return (
    <span aria-hidden="true" className="flex shrink-0">
      {kind === 'agent' ? (
        <AgentDot size={size} />
      ) : (
        <>
          <SkillDot size={size} />
          {kind === 'council' && <AgentDot size={size} overlap={overlap} />}
        </>
      )}
    </span>
  )
}

/**
 * One agent, skill, or council on the home page: a solid surface card with a
 * 32px corner and a hairline border that lifts 4px on hover (not with reduced
 * motion). The title link stretches over the whole card.
 */
export function HomeCard({
  item,
  note,
}: {
  item: Pick<
    HomeItem,
    'kind' | 'name' | 'description' | 'authorHandle' | 'to'
  > &
    Partial<Pick<HomeItem, 'likes' | 'detail'>>
  note?: string
}) {
  const likes = item.likes ?? 0
  return (
    <article className="home-card relative flex h-full min-h-[220px] flex-col gap-3 rounded-[32px] border border-line/55 bg-surface p-6 min-[1600px]:min-h-55 min-[1600px]:rounded-3xl">
      <div className="flex items-center gap-2">
        <KindDots kind={item.kind} />
        <span className="eyebrow text-accent-fg">{KIND_LABEL[item.kind]}</span>
        {likes > 0 && (
          <span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-fg-muted">
            <ThumbsUp className="size-3.5" aria-hidden="true" />
            {formatCount(likes)}
            <span className="sr-only"> thumbs up</span>
          </span>
        )}
      </div>

      <h3 className="text-[20px] leading-[1.25] font-semibold tracking-[-0.02em] min-[1600px]:text-[1.25rem]">
        {/* The stretched link makes the whole card one click target. */}
        <Link
          to={item.to}
          className="after:absolute after:inset-0 after:rounded-[32px] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-[var(--lm-accent-text)] min-[1600px]:after:rounded-3xl"
        >
          {item.name}
        </Link>
      </h3>

      <p className="line-clamp-3 text-fg-muted">{item.description}</p>

      {note && (
        <p className="break-words border-t border-line pt-3 leading-relaxed">
          {note}
        </p>
      )}

      <p className="mt-auto text-xs text-fg-muted">
        @{displayAuthorHandle(item.authorHandle)}
        {item.detail && <> · {item.detail}</>}
      </p>
    </article>
  )
}
