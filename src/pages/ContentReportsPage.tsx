import { useEffect, useState } from 'react'
import RequireAccount from '@/components/RequireAccount'
import { PageHold, PageShell } from '@/components/PageShell'
import { cn } from '@/components/ui'
import {
  removalTimeLeft,
  REPORT_REASONS,
  showReportNumber,
  type ContentReportStatus,
} from '@/lib/legal'
import {
  updateContentReportStatus,
  watchContentReports,
  type ContentReport,
} from '@/services/contentReports'

const STATUSES: readonly {
  value: ContentReportStatus | 'all'
  label: string
}[] = [
  { value: 'all', label: 'All' },
  { value: 'new', label: 'New' },
  { value: 'reviewing', label: 'Looking into it' },
  { value: 'actioned', label: 'Acted on' },
  { value: 'dismissed', label: 'No action' },
]

const label = (status: ContentReportStatus) =>
  STATUSES.find((entry) => entry.value === status)?.label ?? status

export default function ContentReportsPage() {
  return (
    <RequireAccount
      title="Content reports"
      purpose="This private inbox is for administrators."
      reason="Sign in to open the content report inbox."
    >
      <AdminGate />
    </RequireAccount>
  )
}

function AdminGate() {
  const [access, setAccess] = useState<
    'checking' | 'admin' | 'denied' | 'error'
  >('checking')
  useEffect(() => {
    let active = true
    import('@/services/agents')
      .then(({ isCurrentUserAdmin }) => isCurrentUserAdmin())
      .then((admin) => active && setAccess(admin ? 'admin' : 'denied'))
      .catch(() => active && setAccess('error'))
    return () => {
      active = false
    }
  }, [])
  if (access === 'checking') return <PageHold />
  if (access === 'denied')
    return (
      <PageShell title="Access denied">
        <p>This page is private.</p>
      </PageShell>
    )
  if (access === 'error')
    return (
      <PageShell title="Content reports">
        <p role="alert">
          Could not check administrator access. Reload to try again.
        </p>
      </PageShell>
    )
  return <Inbox />
}

const isUrgent = (report: ContentReport) =>
  report.reason === 'intimate-image' &&
  (report.status === 'new' || report.status === 'reviewing')

function Inbox() {
  const [reports, setReports] = useState<ContentReport[] | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<ContentReportStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState('')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(
    () =>
      watchContentReports(setReports, () => {
        setReports(null)
        setError('Could not load content reports. Refresh to try again.')
      }),
    [],
  )

  const needle = search.trim().toUpperCase().replace(/^R-/, '')
  // Open intimate image reports come first, whatever their age.
  const visible = (reports ?? [])
    .filter(
      (report) =>
        (filter === 'all' || report.status === filter) &&
        (!needle || report.id.includes(needle)),
    )
    .sort(
      (a, b) =>
        Number(isUrgent(b)) - Number(isUrgent(a)) ||
        // Least time left first.
        (isUrgent(a) ? a.createdAt.localeCompare(b.createdAt) : 0),
    )

  async function change(report: ContentReport, status: ContentReportStatus) {
    setBusy(report.path)
    setError('')
    try {
      await updateContentReportStatus(report.path, status)
    } catch {
      setError('Could not save the change. Please try again.')
    } finally {
      setBusy('')
    }
  }

  return (
    <PageShell title="Content reports" wide>
      <p className="mb-4">
        Private admin inbox ·{' '}
        {reports?.filter((r) => r.status === 'new').length ?? '—'} new
      </p>
      {error && (
        <p role="alert" className="mb-3 text-danger-text">
          {error}
        </p>
      )}
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Filter by status"
      >
        {STATUSES.map(({ value, label: text }) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={cn(
              'min-h-10 rounded-full px-4 text-sm font-medium transition',
              filter === value
                ? 'bg-accent text-accent-ink'
                : 'bg-surface-2 text-fg-muted hover:text-fg',
            )}
          >
            {text}
          </button>
        ))}
        <input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Find report number"
          aria-label="Find a report number"
          className="min-h-10 rounded-full border border-line bg-surface-2 px-4 text-sm"
        />
      </div>
      <div className="mt-5 space-y-3">
        {reports === null && !error && <p>Loading content reports…</p>}
        {reports !== null && visible.length === 0 && (
          <p>No matching reports.</p>
        )}
        {visible.map((report) => (
          <article
            key={report.path}
            className={cn(
              'rounded-xl border bg-surface p-4',
              isUrgent(report)
                ? 'border-2 border-danger-text'
                : 'border-line/55',
            )}
          >
            {isUrgent(report) && (
              <p className="mb-2 font-semibold text-danger-text">
                Urgent: intimate image without consent ·{' '}
                {removalTimeLeft(report.createdAt, now)}
              </p>
            )}
            <h2 className="font-mono text-base font-semibold">
              {showReportNumber(report.id)}{' '}
              <span className="font-sans text-sm font-normal text-fg-muted">
                {label(report.status)} ·{' '}
                {report.createdAt.slice(0, 16).replace('T', ' ')} UTC
              </span>
            </h2>
            <dl className="mt-2 space-y-1 text-sm">
              <Row name="Problem">
                {REPORT_REASONS.find((r) => r.value === report.reason)?.label ??
                  report.reason}
              </Row>
              <Row name="Where">{report.location}</Row>
              {report.details && <Row name="Details">{report.details}</Row>}
              <Row name="Reporter email">
                {report.contactEmail || 'Not supplied'}
              </Row>
              {report.signature && (
                <Row name="Signature">{report.signature}</Row>
              )}
              {report.goodFaith && (
                <Row name="Good faith">Statement ticked</Row>
              )}
              <Row name="Reporter account">{report.uid ?? 'Signed out'}</Row>
              <Row name="Sent from page">{report.pagePath}</Row>
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              {STATUSES.filter(
                (s) => s.value !== 'all' && s.value !== report.status,
              ).map((s) => (
                <button
                  key={s.value}
                  type="button"
                  disabled={busy === report.path}
                  onClick={() =>
                    void change(report, s.value as ContentReportStatus)
                  }
                  className="min-h-10 rounded-full bg-surface-2 px-4 text-sm font-medium hover:bg-surface-2/70"
                >
                  Mark: {s.label}
                </button>
              ))}
            </div>
          </article>
        ))}
      </div>
    </PageShell>
  )
}

function Row({ name, children }: { name: string; children: string }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="w-36 shrink-0 text-fg-muted">{name}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  )
}
