import { useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { cn } from '@/components/ui'

/**
 * One line under a vote or comment button for an account whose address is not
 * confirmed. It goes away by itself once the address is confirmed.
 */
export function ConfirmEmailPrompt({
  action,
  className,
}: {
  action: string
  className?: string
}) {
  const { user, needsEmailVerification, sendVerificationEmail } = useAuth()
  const [sending, setSending] = useState(false)
  const [note, setNote] = useState('')
  if (!user || !needsEmailVerification) return null

  async function resend() {
    if (sending) return
    setSending(true)
    try {
      await sendVerificationEmail()
      setNote('Sent. Check your inbox and spam folder.')
    } catch {
      setNote('Could not send it right now. Try again in a few minutes.')
    } finally {
      setSending(false)
    }
  }

  return (
    <p
      role="status"
      className={cn('text-xs text-fg [overflow-wrap:anywhere]', className)}
    >
      Confirm your email to {action}. Open the link we sent to {user.email}.{' '}
      {note || (
        <button
          type="button"
          onClick={() => void resend()}
          className="font-medium text-accent-fg underline underline-offset-2"
        >
          {sending ? 'Sending' : 'Send it again'}
        </button>
      )}
    </p>
  )
}
