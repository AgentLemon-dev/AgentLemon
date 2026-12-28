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
 * under the welcome pop-up and every other dialog. On phones it is a slim
 * one-line bar in the page flow above the headline, so it covers nothing.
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
      className="relative flex w-full items-center gap-2 rounded-xl border border-line bg-surface-2 py-1 pr-1 pl-3 text-sm md:fixed md:inset-x-auto md:right-8 md:bottom-8 md:z-40 md:block md:w-88 md:rounded-2xl md:bg-surface md:p-5 md:shadow-lift"
    >
      <button
        type="button"
        onClick={dismiss}
        aria-label="Close"
        className="order-2 ml-auto grid size-10 shrink-0 place-items-center rounded-full text-fg-muted transition hover:bg-surface hover:text-fg md:absolute md:top-1 md:right-1 md:order-none md:ml-0 md:hover:bg-surface-2"
      >
        <X className="size-5" />
      </button>
      <h2
        id={titleId}
        className="sr-only md:not-sr-only md:pr-8 md:text-lg md:font-semibold md:tracking-normal"
      >
        Enterprise Beta
      </h2>
      <p id={textId} className="text-fg-muted md:mt-1">
        <span className="md:hidden">Beta: features may change.</span>
        <span className="hidden md:inline">
          AgentLemon Enterprise is currently in beta testing. Some features may
          change as we improve the experience.
        </span>
      </p>
      <button
        type="button"
        onClick={dismiss}
        className={`${primaryButtonClass} mt-3 max-md:hidden`}
      >
        Got it
      </button>
    </div>
  )
}
