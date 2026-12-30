import { ChevronLeft, ChevronRight } from 'lucide-react'
import { secondaryButtonClass } from '@/components/ui'
import { Link } from '@/router/Router'
import type { LegalKind } from './LegalDocument'

/**
 * Back and forward between the two documents: home, Terms, Privacy, home.
 * The links on the agreement box open a new tab, which has no browser Back.
 */
const AROUND = {
  terms: {
    back: { to: '/', label: 'Home' },
    forward: { to: '/privacy', label: 'Privacy' },
  },
  privacy: {
    back: { to: '/terms', label: 'Terms' },
    forward: { to: '/', label: 'Home' },
  },
} as const

export function LegalArrows({
  kind,
  place,
}: {
  kind: LegalKind
  place: 'top' | 'bottom'
}) {
  const { back, forward } = AROUND[kind]
  return (
    <div
      // Not <nav>: the theme draws the top bar's rule under every one.
      role="group"
      aria-label={`Terms and Privacy, ${place}`}
      className="flex justify-between gap-3"
    >
      <Link to={back.to} className={secondaryButtonClass}>
        <ChevronLeft className="size-4" aria-hidden="true" />
        {back.label}
      </Link>
      <Link to={forward.to} className={secondaryButtonClass}>
        {forward.label}
        <ChevronRight className="size-4" aria-hidden="true" />
      </Link>
    </div>
  )
}
