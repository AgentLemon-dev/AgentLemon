import { PageShell } from '@/components/PageShell'
import { BugReportForm } from '@/components/bugReports/BugReportForm'
import { cleanPagePath } from '@/lib/bugReportPage'
import { useRoute } from '@/router/Router'

export default function BugReportPage() {
  const { location } = useRoute()
  const from = cleanPagePath(new URLSearchParams(location.search).get('from'))
  return (
    <PageShell title="Report a bug">
      <p className="mb-5">
        Tell us what went wrong. You can send a report without signing in.
      </p>
      <BugReportForm initialPage={from} />
    </PageShell>
  )
}
