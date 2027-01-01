import { X } from 'lucide-react'
import { cn } from '@/components/ui'
import type { ReactNode } from 'react'
import { closeDetail, useRoute } from '@/router/Router'
import type { RouteName } from '@/router/routes'

const closeFallbacks: Partial<Record<RouteName, string>> = {
  studio: '/agents',
  'skill-upload': '/skills',
  settings: '/',
  connect: '/',
  profile: '/',
  'council-member': '/councils',
  'demo-requests': '/enterprise',
  review: '/me',
  'find-people': '/me',
  connections: '/me',
  suggestions: '/',
  about: '/',
  'not-found': '/',
}

const pageWidths = {
  standard: 'max-w-3xl',
  expanded: 'max-w-240',
  legal: 'max-w-240 md:max-w-288',
  wide: 'max-w-6xl',
}

/**
 * The frame for every page except the home page: a `main` landmark, a
 * centered glass panel, and the page's h1. The router focuses that h1 after a
 * navigation.
 */
export function PageShell({
  title,
  titleAction,
  children,
  onClose,
  bare = false,
  wide = false,
  width = wide ? 'wide' : 'standard',
  compact = false,
}: {
  title: ReactNode
  titleAction?: ReactNode
  children?: ReactNode
  onClose?: () => void
  /** On phones, drop the page padding and panel so the content fills the screen. */
  bare?: boolean
  /** Use the full page width instead of the narrow reading column. */
  wide?: boolean
  width?: keyof typeof pageWidths
  /** Leave more vertical space for the content on desktop. */
  compact?: boolean
}) {
  const { route, go } = useRoute()
  const fallback = closeFallbacks[route.name]
  const close =
    onClose ?? (fallback ? () => closeDetail(go, fallback) : undefined)
  return (
    <main
      className={cn(
        'mx-auto w-full flex-1',
        pageWidths[width],
        bare ? 'px-0 py-0 sm:px-6 sm:py-16' : 'px-4 py-12 sm:px-6 sm:py-16',
        compact && 'md:py-3',
      )}
    >
      <div
        className={cn(
          bare
            ? 'p-3 sm:glass sm:rounded-2xl sm:p-8'
            : 'glass rounded-2xl p-6 sm:p-8',
          compact && 'md:py-3',
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <h1
            tabIndex={-1}
            className={cn(
              'min-w-0 break-words font-semibold tracking-[-0.02em] outline-none',
              bare ? 'text-2xl sm:text-4xl' : 'text-4xl',
            )}
          >
            {title}
          </h1>
          {titleAction}
          {close && (
            <button
              type="button"
              onClick={close}
              className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-surface-2 px-3 text-sm font-medium text-fg hover:bg-surface"
            >
              <X className="size-5" aria-hidden="true" />
              Close
            </button>
          )}
        </div>
        {children && <div className="mt-3 text-sm text-fg">{children}</div>}
      </div>
    </main>
  )
}

/**
 * Keeps the footer offscreen while a page loads and announces the wait.
 */
export function PageHold({ message = 'Loading page…' }: { message?: string }) {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
      <p role="status" className="text-fg-muted">
        {message}
      </p>
    </main>
  )
}
