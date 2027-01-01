import { PageShell } from '@/components/PageShell'
import { LegalArrows } from '@/components/legal/LegalArrows'
import { LegalDocument, LEGAL_TITLES } from '@/components/legal/LegalDocument'
import '@/components/legal/legalLayout.css'

export default function PrivacyPage() {
  return (
    <PageShell title={LEGAL_TITLES.privacy} width="expanded">
      <div className="legal-document space-y-4">
        <LegalArrows kind="privacy" place="top" />
        <LegalDocument kind="privacy" />
        <LegalArrows kind="privacy" place="bottom" />
      </div>
    </PageShell>
  )
}
