import { useId, useState, type FormEvent } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { primaryButtonClass } from '@/components/ui'
import {
  GOOD_FAITH_TEXT,
  REMOVAL_PROMISE,
  REPORT_REASONS,
  showReportNumber,
  type ReportReason,
} from '@/lib/legal'
import {
  ContentReportRateLimitError,
  submitContentReport,
} from '@/services/contentReports'

const fieldClass =
  'w-full rounded-xl border border-line bg-surface-2 p-3 text-fg placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent-fg'

/** Report content on AgentLemon. Works without an account; every report gets a number. */
export function ContentReportForm({
  initialLocation = '',
}: {
  initialLocation?: string
}) {
  const { user } = useAuth()
  const id = useId()
  const [reason, setReason] = useState<ReportReason>('harmful')
  const [location, setLocation] = useState(initialLocation)
  const [details, setDetails] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [signature, setSignature] = useState('')
  const [goodFaith, setGoodFaith] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [number, setNumber] = useState<string | null>(null)
  // Only the address is asked for: nobody should have to describe the image.
  const intimate = reason === 'intimate-image'

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    const where = location.trim()
    if (where.length < 3) {
      setError('Say where the content is: paste its address or describe it.')
      return
    }
    if (reason === 'other' && details.trim().length < 10) {
      setError('Tell us a little more: at least 10 characters.')
      return
    }
    if (intimate) {
      if (!contactEmail.trim()) {
        setError('Add your email so we can reach you about this request.')
        return
      }
      if (signature.trim().length < 2) {
        setError('Sign by typing your full name.')
        return
      }
      if (!goodFaith) {
        setError('Tick the statement to send this request.')
        return
      }
    }
    setSubmitting(true)
    setError('')
    try {
      const sent = await submitContentReport({
        reason,
        location: where.slice(0, 2048),
        details: intimate ? '' : details.trim(),
        contactEmail: contactEmail.trim(),
        pagePath: window.location.pathname.slice(0, 2048),
        ...(user ? { uid: user.uid } : {}),
        ...(intimate
          ? { signature: signature.trim(), goodFaith: true as const }
          : {}),
      })
      setNumber(sent)
    } catch (failure) {
      setError(
        failure instanceof ContentReportRateLimitError
          ? failure.message
          : 'We could not send your report. Your text is still here; please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (number)
    return (
      <div role="status" className="space-y-2 py-4">
        <h2 className="text-xl font-semibold tracking-normal">
          Thank you. Your report is in.
        </h2>
        <p>
          Your report number is{' '}
          <strong data-testid="report-number" className="font-mono">
            {showReportNumber(number)}
          </strong>
          . Keep it: quote it if you write to us about this report.
        </p>
      </div>
    )

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <label htmlFor={`${id}-reason`} className="block space-y-1.5">
        <span className="font-medium">What is the problem</span>
        <select
          id={`${id}-reason`}
          className={fieldClass}
          value={reason}
          onChange={(event) => setReason(event.target.value as ReportReason)}
        >
          {REPORT_REASONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      <label htmlFor={`${id}-location`} className="block space-y-1.5">
        <span className="font-medium">Where is it (required)</span>
        <input
          id={`${id}-location`}
          className={fieldClass}
          value={location}
          onChange={(event) => setLocation(event.target.value)}
          maxLength={2048}
          placeholder="Paste the address of the page, or describe where to find it"
        />
      </label>

      {intimate ? (
        <p className="rounded-xl border border-line bg-surface-2 p-3 text-sm">
          Tell us only where it is. Please do not upload, copy or describe the
          image. {REMOVAL_PROMISE}
        </p>
      ) : (
        <label htmlFor={`${id}-details`} className="block space-y-1.5">
          <span className="font-medium">
            Details {reason === 'other' ? '(required)' : '(optional)'}
          </span>
          <textarea
            id={`${id}-details`}
            className={fieldClass}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            maxLength={2000}
            rows={5}
          />
          <span className="block text-xs text-fg-muted">
            Up to 2,000 characters
          </span>
        </label>
      )}

      <label htmlFor={`${id}-email`} className="block space-y-1.5">
        <span className="font-medium">
          Your email {intimate ? '(required)' : '(optional)'}
        </span>
        <input
          id={`${id}-email`}
          className={fieldClass}
          type="email"
          value={contactEmail}
          onChange={(event) => setContactEmail(event.target.value)}
          maxLength={254}
          autoComplete="email"
        />
        <span className="block text-xs text-fg-muted">
          {intimate
            ? 'So we can reach you about this request.'
            : 'Only if you want us to be able to write back.'}
        </span>
      </label>

      {intimate && (
        <>
          <label htmlFor={`${id}-signature`} className="block space-y-1.5">
            <span className="font-medium">Your signature (required)</span>
            <input
              id={`${id}-signature`}
              className={fieldClass}
              value={signature}
              onChange={(event) => setSignature(event.target.value)}
              maxLength={200}
              autoComplete="name"
              placeholder="Type your full name"
            />
          </label>
          <label className="flex min-h-11 gap-3 text-sm">
            <input
              type="checkbox"
              checked={goodFaith}
              onChange={(event) => setGoodFaith(event.target.checked)}
              className="mt-0.5 size-5 shrink-0"
            />
            <span>{GOOD_FAITH_TEXT}</span>
          </label>
        </>
      )}

      {error && (
        <p role="alert" className="text-danger-text">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={submitting}
        className={primaryButtonClass}
      >
        {submitting ? 'Sending…' : 'Send report'}
      </button>
    </form>
  )
}
