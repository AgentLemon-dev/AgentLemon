import { MailWarning } from 'lucide-react'
import { useId, useState, type MouseEvent } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { cn } from '../ui'

const reminderLink =
  'rounded-sm text-xs font-semibold underline underline-offset-2 aria-disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg'

/** The same verification actions in the phone menu and on the desktop profile. */
export function EmailVerificationReminder({
  className,
}: {
  className?: string
}) {
  const { user, needsEmailVerification, refreshUser, sendVerificationEmail } =
    useAuth()
  const titleId = useId()
  const [resend, setResend] = useState<'idle' | 'sending' | 'sent' | 'failed'>(
    'idle',
  )
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState<'idle' | 'checking' | 'not-yet'>(
    'idle',
  )

  if (!user || !needsEmailVerification) return null

  async function onCheckVerified(event: MouseEvent<HTMLButtonElement>) {
    if (checking === 'checking') return
    const button = event.currentTarget
    const returnFocus =
      button
        .closest('[role="dialog"]')
        ?.querySelector<HTMLElement>('[data-autofocus]') ??
      button.closest('main')?.querySelector<HTMLElement>('h1')
    setChecking('checking')
    setError(null)
    try {
      const fresh = await refreshUser()
      // A verified user drops the reminder through the auth listener.
      setChecking(fresh?.emailVerified ? 'idle' : 'not-yet')
      if (
        fresh?.emailVerified &&
        (document.activeElement === button ||
          document.activeElement === document.body)
      ) {
        returnFocus?.focus({ preventScroll: true })
      }
    } catch {
      setChecking('idle')
      setError('Could not check right now. Try again in a minute.')
    }
  }

  async function onResend() {
    if (resend === 'sending') return
    setResend('sending')
    try {
      await sendVerificationEmail()
      setResend('sent')
    } catch {
      setResend('failed')
    }
  }

  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        'rounded-2xl border border-line warning-tint p-3.5 text-sm',
        className,
      )}
    >
      <p id={titleId} className="flex items-center gap-1.5 font-medium">
        <MailWarning className="size-4 shrink-0" aria-hidden="true" />
        Verify your email
      </p>
      <p className="mt-1 text-xs leading-relaxed">
        Open the link we sent to {user.email}. Publishing and friend requests
        unlock once it is confirmed.
      </p>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        <button
          type="button"
          onClick={onCheckVerified}
          aria-disabled={checking === 'checking' || undefined}
          className={reminderLink}
        >
          {checking === 'checking' ? 'Checking' : 'I have confirmed it'}
        </button>
        <button
          type="button"
          onClick={onResend}
          aria-disabled={resend === 'sending' || undefined}
          className={reminderLink}
        >
          {resend === 'sending' ? 'Sending' : 'Send the email again'}
        </button>
      </div>
      {resend === 'sent' && (
        <p role="status" className="mt-1 text-xs">
          Sent. Check your inbox and spam folder.
        </p>
      )}
      {resend === 'failed' && (
        <p role="status" className="mt-1 text-xs">
          Could not send it right now. Try again in a few minutes.
        </p>
      )}
      {checking === 'not-yet' && (
        <p role="status" className="mt-1 text-xs">
          Not confirmed yet. Open the link in the email, then try again.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-danger-text">
          {error}
        </p>
      )}
    </section>
  )
}
