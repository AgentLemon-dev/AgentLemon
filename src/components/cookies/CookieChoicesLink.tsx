import { useEffect, useRef, useState } from 'react'
import { ANALYTICS_ID } from '@/lib/analytics'
import { saveCookieChoice, useCookieChoice } from '@/lib/cookieChoice'
import { CookieButtons, CookieQuestion } from './CookieAnswer'

/**
 * "Cookie choices" at the bottom of every page, where anyone can change their
 * answer (the Privacy Policy promises it). It stays even while Analytics is
 * not set up, and then says there is nothing to choose.
 */
export function CookieChoicesLink() {
  const choice = useCookieChoice()
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (open && element && !element.open) element.showModal()
    else if (!open && element?.open) element.close()
  }, [open])

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        className="cursor-pointer rounded-full hover:text-fg max-md:inline-flex max-md:min-h-11 max-md:items-center"
      >
        Cookie choices
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="cookie-choices-title"
        data-nosnippet=""
        onClose={() => {
          setOpen(false)
          trigger.current?.focus()
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close()
        }}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-3xl border border-line bg-surface p-0 text-fg shadow-lift backdrop:bg-page/80"
      >
        <div className="p-6 sm:p-8">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2
              id="cookie-choices-title"
              className="text-2xl font-semibold tracking-normal"
            >
              Cookie choices
            </h2>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="min-h-11 rounded-full bg-surface-2 px-4 text-sm font-medium hover:bg-surface"
            >
              Close
            </button>
          </div>
          <p aria-live="polite" className="mb-2 font-semibold">
            Google Analytics is{' '}
            {ANALYTICS_ID && choice === 'allow' ? 'on' : 'off'}.
          </p>
          {ANALYTICS_ID ? (
            <>
              <CookieQuestion onNavigate={() => dialog.current?.close()} />
              <CookieButtons onAnswer={saveCookieChoice} className="mt-5" />
            </>
          ) : (
            <p className="text-sm text-fg">
              We don’t use it on this site right now, so there is nothing to
              choose. If that changes, we’ll ask you first.
            </p>
          )}
        </div>
      </dialog>
    </>
  )
}
