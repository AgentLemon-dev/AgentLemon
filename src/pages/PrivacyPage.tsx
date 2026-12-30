import { PageShell } from '@/components/PageShell'
import { LegalArrows } from '@/components/legal/LegalArrows'
import { LegalDocument, LEGAL_TITLES } from '@/components/legal/LegalDocument'

export default function PrivacyPage() {
  return (
    <PageShell title={LEGAL_TITLES.privacy}>
      <div className="space-y-4">
        <LegalArrows kind="privacy" place="top" />
        <LegalDocument kind="privacy" />
        <LegalArrows kind="privacy" place="bottom" />
      </div>
    </PageShell>
  )
}
