import { PageShell } from '@/components/PageShell'
import { LegalArrows } from '@/components/legal/LegalArrows'
import { LegalDocument, LEGAL_TITLES } from '@/components/legal/LegalDocument'

export default function TermsPage() {
  return (
    <PageShell title={LEGAL_TITLES.terms}>
      <div className="space-y-4">
        <LegalArrows kind="terms" place="top" />
        <LegalDocument kind="terms" />
        <LegalArrows kind="terms" place="bottom" />
      </div>
    </PageShell>
  )
}
