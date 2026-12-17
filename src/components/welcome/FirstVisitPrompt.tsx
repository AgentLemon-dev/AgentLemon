import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { lockBodyScroll } from '@/lib/scrollLock'
import { Link, useRoute } from '@/router/Router'
import { primaryButtonClass, secondaryButtonClass } from '../ui'

const SEEN_KEY = 'agentlemon.firstVisit.seen'
/** Pages that must never be covered: the Academy itself and the AI app's approval screen. */
const SKIP_ROUTES = ['academy', 'connect']

function alreadySeen(): boolean {
  try {
    return globalThis.localStorage?.getItem(SEEN_KEY) === '1'
  } catch {
    return true
  }
}

function markSeen() {
  try {
    globalThis.localStorage?.setItem(SEEN_KEY, '1')
  } catch {
    /* Storage can be disabled. It then shows once per page load. */
  }
}

/**
 * The one welcome pop-up (README section 4, 2026-12-17). It shows once per
 * browser, to everyone, signed in or not, and has a single job: point a new
 * person at the Academy. Nothing is stored on a record; the "seen" flag is
 * browser storage.
 */
export function FirstVisitPrompt() {
  const { route } = useRoute()
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const skipped = SKIP_ROUTES.includes(route.name)

  // Marked seen only when it is dismissed, never when it appears. A page that
  // is about to reload (a test-account reset right after sign-in) can then
  // never use the flag up for the page that replaces it.
  useEffect(() => {
    if (skipped || alreadySeen()) return
    setOpen(true)
  }, [skipped])

  function dismiss() {
    markSeen()
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    const unlock = lockBodyScroll()
    dialogRef.current?.focus()
    return () => {
      unlock()
      previouslyFocused?.focus()
    }
  }, [open])

  if (!open) return null

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      dismiss()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled])',
    )
    if (!focusable || focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div
        className="absolute inset-0 bg-page/80"
        onClick={dismiss}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="relative w-full max-w-md rounded-t-3xl bg-surface p-6 shadow-lift focus:outline-none sm:rounded-3xl sm:p-8"
      >
        <button
          type="button"
          onClick={dismiss}
          aria-label="Close"
          className="absolute right-3 top-3 grid size-10 place-items-center rounded-full text-fg-muted transition hover:bg-surface-2 hover:text-fg"
        >
          <X className="size-5" />
        </button>
        <h2
          id={titleId}
          className="pr-8 text-2xl font-semibold tracking-[-0.02em]"
        >
          Unsure where to start?
        </h2>
        <p className="mt-3 text-fg-muted">
          Try the AgentLemon Academy. In 10 minutes it teaches you everything
          you need to know about the site, AI agents and skills.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/academy" onClick={dismiss} className={primaryButtonClass}>
            Start the Academy
          </Link>
          <button
            type="button"
            onClick={dismiss}
            className={secondaryButtonClass}
          >
            Not now
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
