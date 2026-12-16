import { lockBodyScroll } from '@/lib/scrollLock'
import { X } from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '@/auth/AuthProvider'
import { suggestHandle } from '@/lib/autoHandle'
import { Link, useRoute } from '@/router/Router'
import { ConnectorCard } from '../ConnectorCard'
import { rememberProfile } from '../profile/profileMemory'
import { UsernameForm, type SavedProfile } from '../profile/UsernameForm'
import { PreferencesStep } from './PreferencesStep'
import { primaryButton, secondaryButton, textLink } from '../studio/parts'
import { cn } from '../ui'

interface WelcomeDialogProps {
  uid: string
  suggestedName: string
  avatarUrl: string | null
  onClose: () => void
}

/**
 * The one-time welcome step. First the connector link, then a username.
 * Both are optional, and closing it in any way counts as done. Closing it
 * without a username makes one up (README section 4, 2026-12-16), so Save
 * and publishing work later without a dead end.
 */
export function WelcomeDialog({
  uid,
  suggestedName,
  avatarUrl,
  onClose: closeDialog,
}: WelcomeDialogProps) {
  const { go } = useRoute()
  const { user } = useAuth()
  const [saved, setSaved] = useState<SavedProfile | null>(null)
  const autoHandle = useMemo(() => suggestHandle(user?.email), [user?.email])

  function onClose() {
    if (!saved)
      void import('@/services/profiles')
        .then(({ ensureProfile }) =>
          ensureProfile({
            email: user?.email ?? null,
            displayName: suggestedName,
            avatarUrl,
            preferred: autoHandle,
          }),
        )
        .then((handle) => rememberProfile(uid, handle))
        // Offline or refused: Save and publish make one up later instead.
        .catch(() => {})
    closeDialog()
  }
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    const unlock = lockBodyScroll()
    dialogRef.current?.focus()
    return () => {
      unlock()
      previouslyFocused?.focus()
    }
  }, [])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input, select, [tabindex]:not([tabindex="-1"])',
    )
    if (!focusable || focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  // Portaled to the body: the account menu that mounts this lives inside the
  // nav, whose backdrop blur would otherwise become the containing block for
  // `position: fixed` and pin the dialog to the header.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div
        className="absolute inset-0 bg-page/80"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-surface shadow-lift focus:outline-none sm:rounded-3xl"
      >
        <header className="flex items-start justify-between gap-4 px-5 pt-5 sm:px-7 sm:pt-7">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold tracking-normal">
              Welcome to AgentLemon
            </h2>
            <p className="mt-1 text-sm text-fg-muted">
              Three things worth doing now. All are optional, and you can find
              them later in Settings.
            </p>
            <p className="mt-2 text-sm text-fg-muted">
              New to this? Take the{' '}
              <Link to="/academy" onClick={onClose} className={textLink}>
                10-minute Academy
              </Link>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-10 shrink-0 place-items-center rounded-full text-fg-muted transition hover:bg-surface-2 hover:text-fg"
          >
            <X className="size-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-8 overflow-y-auto px-5 py-6 sm:px-7">
          <section aria-labelledby={`${titleId}-1`}>
            <StepHeading id={`${titleId}-1`} n={1}>
              Connect AgentLemon to your AI
            </StepHeading>
            <ConnectorCard variant="welcome" />
          </section>

          <section aria-labelledby={`${titleId}-2`}>
            <StepHeading id={`${titleId}-2`} n={2}>
              Choose a username
            </StepHeading>
            {saved ? (
              <p role="status" className="text-sm text-fg">
                You are{' '}
                <Link
                  to={`/u/${saved.handle}`}
                  onClick={onClose}
                  className={textLink}
                >
                  @{saved.handle}
                </Link>
                . Agents you publish appear under this name, and friends can
                find you by it.
              </p>
            ) : (
              <>
                <p className="mb-4 text-sm text-fg-muted">
                  Pick your own, or skip and you will be @{autoHandle} for now.
                  You can change it anytime in Settings.
                </p>
                <UsernameForm
                  uid={uid}
                  profile={null}
                  suggestedName={suggestedName}
                  avatarUrl={avatarUrl}
                  onSaved={setSaved}
                />
              </>
            )}
          </section>

          <section aria-labelledby={`${titleId}-3`}>
            <StepHeading id={`${titleId}-3`} n={3}>
              4 quick questions (about 20 seconds)
            </StepHeading>
            <PreferencesStep
              onDone={(savedAnswers) => {
                onClose()
                if (savedAnswers) go('/academy')
              }}
            />
          </section>
        </div>

        <footer className="flex items-center justify-between gap-4 border-t border-line px-5 py-4 sm:px-7">
          <p className="min-w-0 text-sm text-fg-muted">
            {saved ? null : (
              <>
                Skip, and you will be{' '}
                <span className="font-semibold text-fg">@{autoHandle}</span> for
                now. Change it anytime in Settings.
              </>
            )}
          </p>
          <button
            type="button"
            onClick={onClose}
            className={cn(saved ? primaryButton : secondaryButton, 'shrink-0')}
          >
            {saved ? 'Done' : 'Skip for now'}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

function StepHeading({
  id,
  n,
  children,
}: {
  id: string
  n: number
  children: string
}) {
  return (
    <h3
      id={id}
      className="mb-3 flex items-center gap-2 text-sm font-semibold text-fg"
    >
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-semibold text-accent-fg">
        {n}
      </span>
      {children}
    </h3>
  )
}
