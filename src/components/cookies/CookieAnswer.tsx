import { cn, secondaryButtonClass } from '@/components/ui'
import type { CookieChoice } from '@/lib/cookieChoice'
import { Link } from '@/router/Router'

/** The question. Shared by the bar and the Cookie choices window. */
export function CookieQuestion({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <p className="text-sm text-fg">
      Can we use Google Analytics to see how people use the site? It sets
      cookies, and it stays off unless you choose Allow.{' '}
      <Link
        to="/privacy"
        onClick={onNavigate}
        className="font-medium text-accent-fg underline underline-offset-2"
      >
        Privacy Policy
      </Link>
    </p>
  )
}

/** Saying no is exactly as easy as saying yes: same size, same style. */
export function CookieButtons({
  onAnswer,
  className,
}: {
  onAnswer: (choice: CookieChoice) => void
  className?: string
}) {
  const button = cn(secondaryButtonClass, 'w-full border border-line')
  return (
    <div className={cn('grid grid-cols-2 gap-3', className)}>
      <button type="button" className={button} onClick={() => onAnswer('deny')}>
        No thanks
      </button>
      <button
        type="button"
        className={button}
        onClick={() => onAnswer('allow')}
      >
        Allow
      </button>
    </div>
  )
}
