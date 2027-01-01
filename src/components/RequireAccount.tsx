import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import { cn, primaryButtonClass } from './ui'
import { useAuth } from '@/auth/AuthProvider'
import { useRoute } from '@/router/Router'
import { PageHold, PageShell } from './PageShell'

interface RequireAccountProps {
  /** The page's name, used as the heading while signed out. */
  title: string
  /** One line saying what the page is for, shown while signed out. */
  purpose: string
  /** The line at the top of the sign-in dialog. */
  reason: string
  promptOnArrival?: boolean
  width?: ComponentProps<typeof PageShell>['width']
  loadingMessage?: string
  children: ReactNode
}

/**
 * The gate for signed-in pages shows a loading message while a remembered
 * session restores. Signed out, it explains the page, offers "Sign in", and
 * opens the dialog once on arrival; after sign-in the page renders in place.
 * Signing out while here returns to the home page.
 */
export default function RequireAccount({
  title,
  purpose,
  reason,
  promptOnArrival = true,
  width,
  loadingMessage,
  children,
}: RequireAccountProps) {
  const { status, user, openSignIn } = useAuth()
  const { go } = useRoute()
  const asked = useRef(false)
  const wasSignedIn = useRef(false)
  const signedIn = status === 'signed-in' && user !== null

  useEffect(() => {
    if (signedIn) {
      wasSignedIn.current = true
      return
    }
    if (status !== 'signed-out') return
    if (wasSignedIn.current) {
      go('/', { replace: true })
      return
    }
    if (promptOnArrival && !asked.current) {
      asked.current = true
      openSignIn({ reason })
    }
  }, [signedIn, status, go, openSignIn, reason, promptOnArrival])

  if (status === 'restoring') return <PageHold message={loadingMessage} />
  if (signedIn) return <>{children}</>

  return (
    <PageShell title={title} width={width}>
      <p>{purpose}</p>
      <button
        type="button"
        onClick={() => openSignIn({ reason })}
        className={cn(primaryButtonClass, 'mt-5')}
      >
        Sign in
      </button>
    </PageShell>
  )
}
