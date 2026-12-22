import { X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { primaryButtonClass } from '../ui'

const DISMISSED_KEY = 'agentlemon.enterpriseBeta.dismissed'
/** Keeps the notice closed until a reload when browser storage is blocked. */
let dismissedThisLoad = false

function alreadyDismissed(): boolean {
  if (dismissedThisLoad) return true
  try {
    return window.sessionStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

function markDismissed() {
  dismissedThisLoad = true
  try {
    window.sessionStorage.setItem(DISMISSED_KEY, '1')
  } catch {
    /* Storage can be disabled. dismissedThisLoad still holds. */
  }
}

/**
 * The small beta pop-up on /enterprise. It shows until dismissed, once per
 * browser session. It is not modal: the page behind stays usable, and it sits
 * under the welcome pop-up and every other dialog. On phones it lies over the
 * headline, inside the landing's text column, so it never covers a button.
 */
export function EnterpriseBetaNotice() {
  const [open, setOpen] = useState(() => !alreadyDismissed())
  const titleId = useId()
  const textId = useId()

  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      // An open dialog on top gets Escape first.
      if (document.querySelector('[aria-modal="true"], dialog[open]')) return
      markDismissed()
      setOpen(false)
    }
    // Capture, so this runs before a dialog on top closes itself.
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [open])

  if (!open) return null

  function dismiss() {
    markDismissed()
    setOpen(false)
    // The pressed button is about to go; hand keyboard focus to the page.
    document
      .querySelector<HTMLElement>('main h1')
      ?.focus({ preventScroll: true })
  }

  return (
    <div
      role="dialog"
      aria-labelledby={titleId}
      aria-describedby={textId}
      className="absolute inset-x-0 top-7 z-40 rounded-2xl border border-line bg-surface p-4 shadow-lift md:fixed md:inset-x-auto md:top-auto md:right-8 md:bottom-8 md:w-88 md:p-5"
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Close"
        className="absolute top-1 right-1 grid size-10 place-items-center rounded-full text-fg-muted transition hover:bg-surface-2 hover:text-fg"
      >
        <X className="size-5" />
      </button>
      <h2
        id={titleId}
        className="pr-8 text-base font-semibold tracking-normal md:text-lg"
      >
        Enterprise Beta
      </h2>
      <p id={textId} className="mt-1 text-sm text-fg-muted">
        AgentLemon Enterprise is currently in beta testing. Some features may
        change as we improve the experience.
      </p>
      <button
        type="button"
        onClick={dismiss}
        className={`${primaryButtonClass} mt-3`}
      >
        Got it
      </button>
    </div>
  )
}
