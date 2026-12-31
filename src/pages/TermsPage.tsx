import { PageShell } from '@/components/PageShell'
import { LegalArrows } from '@/components/legal/LegalArrows'
import { LegalDocument, LEGAL_TITLES } from '@/components/legal/LegalDocument'
import '@/components/legal/legalLayout.css'

export default function TermsPage() {
  return (
    <PageShell title={LEGAL_TITLES.terms} width="expanded">
      <div className="legal-document space-y-4">
        <LegalArrows kind="terms" place="top" />
        <LegalDocument kind="terms" />
        <LegalArrows kind="terms" place="bottom" />
      </div>
    </PageShell>
  )
}
