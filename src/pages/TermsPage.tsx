import { PageShell } from '@/components/PageShell'
import { LegalDocument, LEGAL_TITLES } from '@/components/legal/LegalDocument'

export default function TermsPage() {
  return (
    <PageShell title={LEGAL_TITLES.terms}>
      <div className="space-y-4">
        <LegalDocument kind="terms" />
      </div>
    </PageShell>
  )
}
