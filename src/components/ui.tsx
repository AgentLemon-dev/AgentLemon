import { displayAuthorHandle } from '@/lib/authorBranding'
import { ArrowRight, Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FRAMEWORK_LABELS, type AgentAuthor, type AgentFramework } from '@/types/agent'
import { Link } from '@/router/Router'
import { COPY_CONFIRMATION_MS, copyText } from '@/lib/clipboard'

/** Joins class names, skipping falsy values. */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ')
}

/** GitHub mark. Inlined because lucide-react no longer ships brand icons. */
export function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.58.23 2.75.11 3.04.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  )
}

/**
 * Primary action: accent fill, pill shape, an arrow, and a gentle lift on
 * hover. Put `<ArrowIcon />` last inside it.
 */
export const primaryButtonClass =
  'group/btn inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-semibold text-accent-ink transition duration-200 hover:-translate-y-0.5 hover:shadow-lift disabled:cursor-not-allowed disabled:opacity-50'

export const secondaryButtonClass =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-surface-2 px-6 text-sm font-semibold text-fg transition duration-200 hover:-translate-y-0.5 hover:shadow-lift disabled:cursor-not-allowed disabled:opacity-50'

export const eyebrowClass = 'eyebrow'

export function ArrowIcon() {
  return (
    <ArrowRight
      aria-hidden="true"
      className="size-4 transition-transform duration-200 group-hover/btn:translate-x-0.5"
    />
  )
}

// FrameworkBadge keeps these label colors to distinguish frameworks at a glance.
const FRAMEWORK_STYLES: Record<AgentFramework, string> = {
  mcp_native: 'text-accent-fg',
  crewai: 'text-[#be123c] dark:text-[#fda4af]',
  langchain: 'text-[#046e50] dark:text-[#6ee7b7]',
  autogen: 'text-[#4338ca] dark:text-[#b4bcff]',
  custom: 'text-fg-muted',
}

/** Plain typographic label. Deliberately not a pill. */
export function FrameworkBadge({ framework }: { framework: AgentFramework }) {
  return (
    <span
      className={cn(
        eyebrowClass,
        FRAMEWORK_STYLES[framework],
      )}
    >
      {FRAMEWORK_LABELS[framework]}
    </span>
  )
}

/**
 * The admin queues still show whether an author is marked "Verified author".
 * The public site does not show it for now (README section 4, 2026-12-13).
 */
export const VERIFIED_AUTHOR_LABEL = 'Verified author'

export function AuthorTag({ author }: { author: AgentAuthor }) {
  const className =
    'inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-fg-muted'
  return (
    <span className={className}>
      <span className="truncate underline-offset-2 group-hover/author:underline">
        @{displayAuthorHandle(author.handle)}
      </span>
    </span>
  )
}

/**
 * The author tag as a link to the author's public profile at /u/<handle>.
 * Raised above a card's stretched click target so it stays clickable.
 */
export function AuthorLink({
  author,
  onNavigate,
}: {
  author: AgentAuthor
  onNavigate?: () => void
}) {
  return (
    <Link
      to={`/u/${author.handle}`}
      onClick={onNavigate}
      title={`See all public agents from @${displayAuthorHandle(author.handle)}`}
      // The invisible ::after grows the tap area to 44 px tall without moving
      // anything (README section 4, 2026-12-16).
      className="group/author relative z-10 inline-flex min-w-0 rounded after:absolute after:-inset-x-1 after:-inset-y-3.5 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
    >
      <AuthorTag author={author} />
    </Link>
  )
}

export function CopyButton({
  text,
  label = 'Copy',
  tone = 'surface',
  emphasizeCopy = false,
  onResult,
}: {
  text: string | null
  label?: string
  tone?: 'surface' | 'primary'
  /** Academy copy buttons opt into the enhanced presentation. */
  emphasizeCopy?: boolean
  onResult?: (manualText: string | null) => void
}) {
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'error'>(
    'idle',
  )
  const timer = useRef<number | undefined>(undefined)
  const active = useRef(false)

  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
      window.clearTimeout(timer.current)
    }
  }, [])

  async function copy() {
    if (!text) return
    window.clearTimeout(timer.current)
    setStatus('copying')
    const result = await copyText(text)
    if (!active.current) return
    setStatus(result)
    onResult?.(result === 'copied' ? null : text)
    if (result === 'copied') {
      timer.current = window.setTimeout(
        () => setStatus('idle'),
        COPY_CONFIRMATION_MS,
      )
    }
  }

  const copied = status === 'copied'
  const emphasize = emphasizeCopy && (status === 'idle' || status === 'copying')
  return (
    <button
      type="button"
      disabled={!text || status === 'copying'}
      onClick={copy}
      className={cn(
        tone === 'primary' && !copied
          ? primaryButtonClass
          : secondaryButtonClass,
        tone === 'surface' &&
          (emphasize ? 'h-10 px-3' : 'h-auto px-2.5 py-1.5 text-xs'),
        copied && 'text-success-text',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg',
      )}
    >
      {copied ? (
        <Check className="size-4 shrink-0" aria-hidden="true" />
      ) : (
        <Copy className={emphasize ? 'size-4 shrink-0' : 'size-3.5'} aria-hidden="true" />
      )}
      <span aria-live="polite">
        {copied
          ? 'Successfully copied!'
          : status === 'error'
            ? 'Copy failed. Try again.'
            : label}
      </span>
    </button>
  )
}

const copyInstructionClass =
  'rounded-lg bg-surface px-3 py-2 text-sm font-semibold text-fg'

/** Monospace block with a header row and a copy action. */
export function CodeBlock({
  code,
  title,
  copyLabel,
  wrap = false,
  emphasizeTitle = false,
}: {
  code: string
  title: ReactNode
  copyLabel?: string
  /** Opt in for a short, direct copy instruction used as the title. */
  emphasizeTitle?: boolean
  /** Wrap long lines instead of scrolling sideways (prose prompts). */
  wrap?: boolean
}) {
  return (
    <div className="code-block overflow-hidden border border-line/55">
      <div
        className={cn(
          'flex items-center justify-between gap-3 border-b border-line px-4 py-2',
          emphasizeTitle && 'flex-wrap',
        )}
      >
        <span
          className={
            emphasizeTitle
              ? cn('min-w-0 break-words', copyInstructionClass)
              : 'truncate text-xs text-fg-muted'
          }
        >
          {title}
        </span>
        <CopyButton
          text={code}
          label={copyLabel}
          emphasizeCopy={emphasizeTitle}
        />
      </div>
      <pre
        className={cn(
          'p-4',
          wrap ? 'whitespace-pre-wrap break-words' : 'overflow-x-auto',
        )}
      >
        <code>{code}</code>
      </pre>
    </div>
  )
}
