import { Settings } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { Link, useRoute } from '@/router/Router'
import { cn } from '../ui'

/** Settings, a gear beside the update bell. Signed-in people only. */
export function SettingsGear() {
  const { status } = useAuth()
  const { route } = useRoute()
  if (status !== 'signed-in') return null
  const current = route.name === 'settings'
  return (
    <Link
      to="/settings"
      aria-label="Settings"
      aria-current={current ? 'page' : undefined}
      data-r="control"
      className={cn(
        'mr-1 inline-flex size-10 items-center justify-center rounded-full text-fg transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg',
        current && 'bg-surface-2',
      )}
    >
      <Settings className="size-5" aria-hidden="true" />
    </Link>
  )
}
