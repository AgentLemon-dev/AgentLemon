import { LogOut } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { describeAuthError } from '@/auth/authErrors'
import { cn } from '../ui'

const actionClass =
  'min-h-9 whitespace-nowrap rounded-xl px-3 text-sm font-semibold aria-disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg'

export function SignOutButton({ signOut }: { signOut: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    cancel.current?.focus()
    const onOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onOutside)
    return () => document.removeEventListener('pointerdown', onOutside)
  }, [open])

  function dismiss() {
    setOpen(false)
    trigger.current?.focus()
  }

  async function confirm() {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await signOut()
      setOpen(false)
    } catch (err) {
      setError(describeAuthError(err, 'sign-out'))
    } finally {
      setPending(false)
    }
  }

  return (
    <div
      ref={root}
      className="relative hidden shrink-0 md:block"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation()
          dismiss()
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label="Sign out"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-disabled={pending || undefined}
        data-r="control"
        onClick={() => {
          if (pending) return
          setError(null)
          setOpen(!open)
        }}
        className="group relative inline-flex size-10 items-center justify-center rounded-full text-fg transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
      >
        <LogOut className="size-5" aria-hidden="true" />
        {!open && (
          <span
            aria-hidden="true"
            className="invisible pointer-events-none absolute right-0 top-full z-10 mt-2 whitespace-nowrap rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg shadow-lift group-hover:visible group-focus-visible:visible"
          >
            Sign out
          </span>
        )}
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-labelledby={titleId}
          data-r="card"
          className="absolute right-0 top-full z-10 mt-2 w-56 rounded-2xl border border-line bg-surface p-3.5 text-fg shadow-lift"
        >
          <p id={titleId} className="text-sm font-semibold">
            Sign out?
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button
              ref={cancel}
              type="button"
              data-r="control"
              onClick={dismiss}
              className={cn(actionClass, 'bg-surface-2 hover:bg-page')}
            >
              Cancel
            </button>
            <button
              type="button"
              aria-disabled={pending || undefined}
              data-r="control"
              onClick={confirm}
              className={cn(
                actionClass,
                'bg-accent text-accent-ink hover:opacity-85',
              )}
            >
              {pending ? 'Signing out' : 'Sign out'}
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-xs text-danger-text">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
