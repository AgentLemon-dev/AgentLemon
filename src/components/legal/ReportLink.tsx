import { Link } from '@/router/Router'

/**
 * "Report" for places with no report box of their own (signed-out visitors,
 * profiles): opens the report form with the address already filled in.
 */
export function ReportLink({
  path,
  about,
  className,
}: {
  path: string
  /** Narrows it down, e.g. which comment on the page. */
  about?: string
  className?: string
}) {
  const address = window.location.origin + path + (about ? ` (${about})` : '')
  return (
    <Link
      to={`/report-content?url=${encodeURIComponent(address)}`}
      className={className}
    >
      Report
    </Link>
  )
}
