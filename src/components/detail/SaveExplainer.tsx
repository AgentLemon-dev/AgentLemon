import { useEffect, useState, type ReactNode } from 'react'
import { Info } from 'lucide-react'
import { secondaryButtonClass } from '@/components/ui'

/**
 * What "Make my version" and "Bookmark" do (README section 4, 2026-12-17).
 * Two short paragraphs each: a hover card where a pointer can hover, and at
 * every width a circled info button that opens both (a bottom sheet on
 * phones, a small dialog on wider screens). Tablets with a mouse get the
 * button too: their hover is unreliable (Aidan, 2026-12-17).
 */
export type ExplainKind = 'agent' | 'skill' | 'council'

export function explainers(kind: ExplainKind) {
  return {
    mine: {
      title: 'Make my version',
      lines: [
        'Puts your own copy in My items, in the category and AIs you pick. Change it however you like, here or by asking your AI.',
        'It is yours now, so the author’s later updates won’t change it.',
      ],
    },
    bookmark: {
      title: 'Bookmark',
      lines: [
        `Keeps this ${kind} exactly as the author shares it. When they publish an update, your bookmark gets it and the bell tells you.`,
        'You can’t edit a bookmark. To change it, make your own version.',
      ],
    },
  }
}

function Body({ title, lines }: { title: string; lines: readonly string[] }) {
  return (
    <>
      <p className="mb-1.5 text-sm font-semibold text-fg">{title}</p>
      <p className="mb-1.5 text-[13px] leading-snug text-fg">{lines[0]}</p>
      <p className="text-[13px] leading-snug text-fg-muted">{lines[1]}</p>
    </>
  )
}

/**
 * Wraps a button with a hover and keyboard-focus card, on screens wide
 * enough to hover. `hidden` turns it off while the button's own menu is open.
 * Phones get no card at all (`max-sm:hidden`), not just an invisible one: an
 * invisible card still takes up room and made the page slide sideways. They
 * use the info button below.
 */
export function HoverExplainer({
  title,
  lines,
  hidden = false,
  children,
}: {
  title: string
  lines: readonly string[]
  hidden?: boolean
  children: ReactNode
}) {
  return (
    <span className="group/explain relative inline-flex">
      {children}
      {!hidden && (
        <span
          role="tooltip"
          className="pointer-events-none invisible absolute left-1/2 top-full max-sm:hidden z-30 mt-3 w-72 -translate-x-1/2 border border-fg bg-surface px-4 py-3 text-left font-normal opacity-0 shadow-lift transition-opacity delay-0 duration-150 sm:group-focus-within/explain:visible sm:group-focus-within/explain:opacity-100 sm:group-focus-within/explain:delay-300 sm:group-hover/explain:visible sm:group-hover/explain:opacity-100 sm:group-hover/explain:delay-300"
        >
          <span
            aria-hidden="true"
            className="absolute -top-[7px] left-1/2 size-3 -translate-x-1/2 rotate-45 border-l border-t border-fg bg-surface"
          />
          <Body title={title} lines={lines} />
        </span>
      )}
    </span>
  )
}

/** A circled info button, shown at every width, that opens both explanations. */
export function InfoExplainer({ kind }: { kind: ExplainKind }) {
  const [open, setOpen] = useState(false)
  const text = explainers(kind)

  useEffect(() => {
    if (!open) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [open])

  return (
    <>
      <button
        type="button"
        aria-label="What is the difference between Make my version and Bookmark?"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="inline-flex size-9 shrink-0 items-center justify-center self-center text-fg-muted hover:text-fg"
      >
        <Info className="size-5" aria-hidden="true" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            aria-label="Close"
            className="absolute inset-0 bg-scrim/60"
            onClick={() => setOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Make my version or Bookmark"
            className="absolute inset-x-0 bottom-0 border-t border-fg bg-surface px-5 pb-6 pt-4 shadow-lift sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[24rem] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:border sm:pt-5"
          >
            <span
              aria-hidden="true"
              className="mx-auto mb-4 block h-1 w-9 rounded-full bg-fg/25 sm:hidden"
            />
            <Body {...text.mine} />
            <hr className="my-4 border-line" />
            <Body {...text.bookmark} />
            <button
              type="button"
              autoFocus
              className={secondaryButtonClass + ' mt-5 h-11 w-full'}
              onClick={() => setOpen(false)}
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  )
}
