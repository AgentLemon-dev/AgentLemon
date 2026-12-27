import { PageShell } from '@/components/PageShell'
import { LegalDocument, LEGAL_TITLES } from '@/components/legal/LegalDocument'

export default function PrivacyPage() {
  return (
    <PageShell title={LEGAL_TITLES.privacy}>
      <div className="space-y-4">
        <LegalDocument kind="privacy" />
      </div>
    </PageShell>
  )
}
