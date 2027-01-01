import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useRoute } from '@/router/Router'

const BugReportForm = lazy(() =>
  import('./BugReportForm').then((module) => ({
    default: module.BugReportForm,
  })),
)

export function BugReportFooterLink({
  className,
  role,
  tabIndex,
  onOpen,
  returnFocus,
}: {
  className?: string
  role?: string
  tabIndex?: number
  onOpen?: () => void
  returnFocus?: () => void
} = {}) {
  const { go } = useRoute()
  const triggerId = useId()
  const [open, setOpen] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [fromPage, setFromPage] = useState('')
  const sent = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (open && element && !element.open) element.showModal()
    else if (!open && element?.open) element.close()
  }, [open])

  return (
    <>
      <Link
        id={triggerId}
        to="/report-bug"
        role={role}
        tabIndex={tabIndex}
        onClick={(event) => {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return
          event.preventDefault()
          const from = window.location.pathname
          onOpen?.()
          if (window.matchMedia('(max-width: 767px)').matches)
            go(
              from === '/report-bug'
                ? from
                : `/report-bug?from=${encodeURIComponent(from)}`,
            )
          else {
            setFromPage(from)
            setShowForm(true)
            setOpen(true)
          }
        }}
        className={className ?? 'rounded-full hover:text-fg'}
      >
        Report a bug
      </Link>
      {/* On the body, so the closed menu's hidden styles never reach it. */}
      {createPortal(
        <dialog
          ref={dialog}
          aria-labelledby="bug-report-dialog-title"
          // The footer menu must not take the form's arrow keys or Escape.
          onKeyDown={(event) => event.stopPropagation()}
          onClose={() => {
            setOpen(false)
            if (sent.current) {
              sent.current = false
              setShowForm(false)
            }
            if (returnFocus) returnFocus()
            else document.getElementById(triggerId)?.focus()
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) dialog.current?.close()
          }}
          className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-3xl border border-line bg-surface p-0 text-fg shadow-lift backdrop:bg-page/80"
        >
          <div className="p-6 sm:p-8">
            <div className="mb-5 flex items-start justify-between gap-4">
              <h2
                id="bug-report-dialog-title"
                className="text-2xl font-semibold tracking-normal"
              >
                Report a bug
              </h2>
              <button
                type="button"
                onClick={() => dialog.current?.close()}
                className="min-h-11 rounded-full bg-surface-2 px-4 text-sm font-medium hover:bg-surface"
              >
                Close
              </button>
            </div>
            {showForm && (
              <Suspense fallback={<p>Loading report form…</p>}>
                <BugReportForm
                  key={fromPage}
                  initialPage={fromPage}
                  onSubmitted={() => {
                    sent.current = true
                  }}
                />
              </Suspense>
            )}
          </div>
        </dialog>,
        document.body,
      )}
    </>
  )
}
