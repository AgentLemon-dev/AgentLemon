import { useEffect, useId, useState, type FormEvent } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PrivacyNote } from '@/components/legal/LegalNotes'
import { primaryButtonClass } from '@/components/ui'
import { BugReportRateLimitError, submitBugReport } from '@/services/bugReports'
import { useTheme } from '@/theme/ThemeProvider'
import { cleanPagePath, NO_PAGE_GIVEN } from '@/lib/bugReportPage'

const fieldClass =
  'w-full rounded-xl border border-line bg-surface-2 p-3 text-fg placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent-fg'

export function BugReportForm({
  onSubmitted,
  initialPage = '',
}: {
  onSubmitted?: () => void
  /** The page the person came from. They can edit it. */
  initialPage?: string
}) {
  const { user } = useAuth()
  const { dark } = useTheme()
  // The report keeps its two-value field: the page was dark or light.
  const theme = dark ? 'dark' : 'light'
  const id = useId()
  const [whatHappened, setWhatHappened] = useState('')
  const [whatExpected, setWhatExpected] = useState('')
  const [contactEmail, setContactEmail] = useState(user?.email ?? '')
  const [contactEmailEdited, setContactEmailEdited] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const buildId = (import.meta.env.VITE_APP_BUILD_ID ?? '').slice(0, 100)
  const [pageText, setPageText] = useState(cleanPagePath(initialPage))
  const userAgent = navigator.userAgent.slice(0, 1000)
  const screenSize = `${window.screen.width} x ${window.screen.height}`

  useEffect(() => {
    if (!contactEmailEdited) setContactEmail(user?.email ?? '')
  }, [contactEmailEdited, user?.uid, user?.email])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    const happened = whatHappened.trim()
    if (happened.length < 10 || happened.length > 2000) {
      setError('Describe what happened in 10 to 2,000 characters.')
      return
    }

    const typedPage = pageText.trim()
    if (typedPage && cleanPagePath(typedPage) === '') {
      setError('Write the page as an address starting with /, like /skills.')
      return
    }
    const pagePath = typedPage || NO_PAGE_GIVEN

    setSubmitting(true)
    setError('')
    try {
      await submitBugReport({
        whatHappened: happened,
        whatExpected: whatExpected.trim(),
        contactEmail: contactEmail.trim(),
        pagePath,
        userAgent,
        screenSize,
        theme,
        buildId,
        ...(user ? { uid: user.uid } : {}),
      })
      setSubmitted(true)
      onSubmitted?.()
    } catch (reason) {
      setError(
        reason instanceof BugReportRateLimitError
          ? reason.message
          : 'We could not send your report. Your text is still here; please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted)
    return (
      <div role="status" className="space-y-2 py-4">
        <h3 className="text-xl font-semibold tracking-normal">Thank you</h3>
        <p>Your bug report has been sent.</p>
      </div>
    )

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <label htmlFor={`${id}-happened`} className="block space-y-1.5">
        <span className="font-medium">What happened (required)</span>
        <textarea
          id={`${id}-happened`}
          className={fieldClass}
          value={whatHappened}
          onChange={(event) => setWhatHappened(event.target.value)}
          required
          minLength={10}
          maxLength={2000}
          rows={5}
          aria-describedby={`${id}-happened-help`}
        />
        <span
          id={`${id}-happened-help`}
          className="block text-xs text-fg-muted"
        >
          10 to 2,000 characters
        </span>
      </label>

      <label htmlFor={`${id}-expected`} className="block space-y-1.5">
        <span className="font-medium">What you expected (optional)</span>
        <textarea
          id={`${id}-expected`}
          className={fieldClass}
          value={whatExpected}
          onChange={(event) => setWhatExpected(event.target.value)}
          maxLength={1000}
          rows={3}
        />
        <span className="block text-xs text-fg-muted">
          Up to 1,000 characters
        </span>
      </label>

      <label htmlFor={`${id}-email`} className="block space-y-1.5">
        <span className="font-medium">Contact email (optional)</span>
        <input
          id={`${id}-email`}
          className={fieldClass}
          type="email"
          value={contactEmail}
          onChange={(event) => {
            setContactEmailEdited(true)
            setContactEmail(event.target.value)
          }}
          maxLength={254}
          autoComplete="email"
        />
      </label>

      <label htmlFor={`${id}-page`} className="block space-y-1.5">
        <span className="font-medium">Page with the problem</span>
        <input
          id={`${id}-page`}
          className={fieldClass}
          type="text"
          inputMode="url"
          value={pageText}
          onChange={(event) => setPageText(event.target.value)}
          maxLength={2048}
          placeholder="/skills"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <span className="block text-xs text-fg-muted">
          {cleanPagePath(initialPage)
            ? 'We filled in the page you came from. Change it if the problem was somewhere else.'
            : 'Optional. Write the page where it went wrong, like /skills.'}
        </span>
      </label>

      <fieldset className="space-y-2">
        <legend className="font-medium">Automatically included</legend>
        <p className="text-xs text-fg-muted">
          These details help us reproduce the problem and are sent with your
          report.
        </p>
        <ReadOnlyField label="Browser user agent" value={userAgent} />
        <ReadOnlyField label="Screen size" value={screenSize} />
        <ReadOnlyField label="Theme" value={theme} />
        <ReadOnlyField
          label="App build ID"
          value={buildId || 'Not available'}
        />
      </fieldset>

      {error && (
        <p role="alert" className="text-danger-text">
          {error}
        </p>
      )}
      <PrivacyNote />
      <button
        type="submit"
        disabled={submitting}
        className={primaryButtonClass}
      >
        {submitting ? 'Sending…' : 'Send bug report'}
      </button>
    </form>
  )
}

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  const id = useId()
  return (
    <label htmlFor={id} className="block space-y-1">
      <span className="text-xs text-fg-muted">{label}</span>
      <input
        id={id}
        readOnly
        value={value}
        className="w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg-muted"
      />
    </label>
  )
}
