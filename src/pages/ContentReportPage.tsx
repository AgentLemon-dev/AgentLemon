import { PageShell } from '@/components/PageShell'
import { ContentReportForm } from '@/components/legal/ContentReportForm'

export default function ContentReportPage() {
  // A link from a card or item page can pass the address in ?url=.
  const given = new URLSearchParams(window.location.search).get('url') ?? ''
  return (
    <PageShell title="Report content">
      <p className="mb-5">
        See something that should not be on AgentLemon? Tell us. You do not need
        an account, and you get a report number when you send it.
      </p>
      <ContentReportForm initialLocation={given.slice(0, 2048)} />
    </PageShell>
  )
}
