import type { ReactNode } from 'react'
import { PageShell } from '@/components/PageShell'
import { primaryButtonClass } from '@/components/ui'
import { useCompanyOff } from '@/lib/companyLimits'
import { COMPANY_OFF_TEXT, type MemberFeature } from '@/lib/memberRules'
import { Link } from '@/router/Router'

/** The line shown in place of something a company switched off. */
export function CompanyOffNote({ about }: { about?: string }) {
  return (
    <p role="status" className="rounded-xl bg-surface-2 px-4 py-3 text-sm">
      {about && <strong>{about}: </strong>}
      {COMPANY_OFF_TEXT}
    </p>
  )
}

/** Shows the line instead of the children while the feature is off. */
export function UnlessCompanyOff({
  feature,
  children,
}: {
  feature: MemberFeature
  children: ReactNode
}) {
  return useCompanyOff(feature) ? <CompanyOffNote /> : children
}

/** A whole page that is off. */
export function CompanyOffPage() {
  return (
    <PageShell title="Not available">
      <p className="text-base">{COMPANY_OFF_TEXT}</p>
      <Link
        to="/enterprise?workspace=library"
        className={`${primaryButtonClass} mt-5`}
      >
        Open the company library
      </Link>
    </PageShell>
  )
}
