import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { DeleteAccount } from '@/components/settings/DeleteAccount'
import { primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import {
  agreedKey,
  isDeleteOnly,
  LEGAL_VERSION,
  setDeleteOnly,
  takeTick,
} from '@/lib/legal'
import { lockBodyScroll } from '@/lib/scrollLock'
import { useRoute } from '@/router/Router'
import type { RouteName } from '@/router/routes'
import { TermsCheckbox } from './TermsCheckbox'

/** Pages that stay readable while the question is open. */
const OPEN_ROUTES: readonly RouteName[] = [
  'terms',
  'privacy',
  'content-report',
  'bug-report',
]

/** `later`: the record could not be read, so ask on a later page load. */
type Answer = 'agreed' | 'first-time' | 'changed' | 'later'

// One check per person at a time: the tick is consumed by reading it, so a
// second mount must wait for the first answer, not start over.
const checking = new Map<string, Promise<Answer>>()

function remember(uid: string) {
  try {
    localStorage.setItem(agreedKey(uid), LEGAL_VERSION)
  } catch {
    /* Storage can be disabled: the record is read again next time. */
  }
}

function remembered(uid: string): boolean {
  try {
    return localStorage.getItem(agreedKey(uid)) === LEGAL_VERSION
  } catch {
    return false
  }
}

async function check(uid: string): Promise<Answer> {
  // Ticked on the sign-in box in this tab, possibly before a Google redirect.
  const ticked = takeTick(window.sessionStorage) === LEGAL_VERSION
  if (!ticked && remembered(uid)) return 'agreed'
  const store = await import('@/services/termsAgreement')
  if (ticked) {
    try {
      await store.recordTermsAgreement(uid)
      remember(uid)
      return 'agreed'
    } catch {
      return 'first-time'
    }
  }
  const stored = await store.loadTermsAgreement(uid)
  if (stored?.version === LEGAL_VERSION) {
    remember(uid)
    return 'agreed'
  }
  return stored ? 'changed' : 'first-time'
}

/**
 * Asks a signed-in person to accept the Terms and Privacy Policy when their
 * stored agreement is missing or older than either live document. The page
 * behind cannot be used until they agree, sign out, or delete the account.
 */
export default function TermsGate({ uid }: { uid: string }) {
  const { route } = useRoute()
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [deleteOnly] = useState(() => isDeleteOnly(window.sessionStorage))

  useEffect(() => {
    if (deleteOnly) return
    let active = true
    let pending = checking.get(uid)
    if (!pending) {
      pending = check(uid)
        .catch((): Answer => 'later')
        .finally(() => checking.delete(uid))
      checking.set(uid, pending)
    }
    void pending.then((next) => active && setAnswer(next))
    return () => {
      active = false
    }
  }, [uid, deleteOnly])

  // No page is left open here: this sign-in was only for deleting.
  if (deleteOnly) return <DeleteOnlyDialog />
  if (answer !== 'first-time' && answer !== 'changed') return null
  if (OPEN_ROUTES.includes(route.name)) return null
  return (
    <AgreementDialog
      uid={uid}
      changed={answer === 'changed'}
      onAgreed={() => setAnswer('agreed')}
    />
  )
}

function AgreementDialog({
  uid,
  changed,
  onAgreed,
}: {
  uid: string
  changed: boolean
  onAgreed: () => void
}) {
  const { signOut } = useAuth()
  const onRequested = useShowDeletionNote()
  const signInAgain = useSignInToDelete()
  const titleId = useId()
  const boxId = useId()
  const [agreed, setAgreed] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const [failure, setFailure] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  async function agree() {
    if (saving) return
    if (!agreed) {
      setError('Tick the box to continue.')
      document.getElementById(boxId)?.focus()
      return
    }
    setSaving(true)
    setFailure(null)
    try {
      const { recordTermsAgreement } = await import('@/services/termsAgreement')
      await recordTermsAgreement(uid)
      remember(uid)
      onAgreed()
    } catch {
      setFailure('We could not save that. Check your connection and try again.')
      setSaving(false)
    }
  }

  return (
    <GateShell titleId={titleId}>
      <h2 id={titleId} className="text-lg font-semibold tracking-normal">
        {changed ? 'Our terms have changed' : 'Before you continue'}
      </h2>
      <p className="mt-2 text-sm text-fg-muted">
        {changed
          ? 'We updated our Terms of Service or Privacy Policy. Please read and accept the new version to keep using your account.'
          : 'Please read and accept our Terms of Service and Privacy Policy to keep using your account.'}
      </p>
      <TermsCheckbox
        className="mt-5"
        id={boxId}
        checked={agreed}
        error={error}
        onChange={(next) => {
          setAgreed(next)
          if (next) setError(undefined)
        }}
      />
      {failure && (
        <p role="alert" className="mt-3 text-sm text-danger-text">
          {failure}
        </p>
      )}
      <button
        type="button"
        onClick={() => void agree()}
        className={`${primaryButtonClass} mt-5 w-full`}
      >
        {saving ? 'Saving' : 'Agree and continue'}
      </button>
      <button
        type="button"
        onClick={() => void signOut().catch(() => {})}
        className={`${secondaryButtonClass} mt-3 w-full`}
      >
        Sign out
      </button>
      {deleting ? (
        <DeleteAccount
          onRequested={onRequested}
          signInAgain={signInAgain}
          unavailable={<CannotDelete />}
        />
      ) : (
        <p className="mt-4 text-center text-sm">
          <button
            type="button"
            onClick={() => setDeleting(true)}
            className="min-h-11 text-fg-muted underline underline-offset-2 hover:text-fg"
          >
            Delete my account instead
          </button>
        </p>
      )}
    </GateShell>
  )
}

/** The official AgentLemon account and admins are never erased from the site. */
function CannotDelete() {
  return (
    <p role="status" className="mt-4 text-sm">
      This is an AgentLemon team account, so it can’t be deleted from here.
      Email support@agentlemon.dev if it needs to be removed.
    </p>
  )
}

/** The modal both questions use: Escape does not answer them. */
function GateShell({
  titleId,
  children,
}: {
  titleId: string
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    return lockBodyScroll()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => event.preventDefault()}
      onClose={() => dialog.current?.showModal()}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-3xl border border-line bg-surface p-6 text-fg shadow-lift backdrop:bg-page/90 sm:p-7"
    >
      {children}
    </dialog>
  )
}

/** Settings shows "your request was sent", so go there as the person leaves. */
function useShowDeletionNote() {
  const { go } = useRoute()
  return () => go('/settings')
}

/** Deleting needs a recent sign-in, and getting one must not need agreeing. */
function useSignInToDelete() {
  const { signOut, openSignIn } = useAuth()
  return () =>
    void signOut()
      .then(() => openSignIn({ deleteOnly: true }))
      .catch(() => {})
}

function DeleteOnlyDialog() {
  const { signOut } = useAuth()
  const onRequested = useShowDeletionNote()
  const signInAgain = useSignInToDelete()
  const titleId = useId()
  return (
    <GateShell titleId={titleId}>
      <h2 id={titleId} className="text-lg font-semibold tracking-normal">
        Delete your account
      </h2>
      <p className="mt-2 text-sm text-fg-muted">
        You signed in without agreeing to the Terms, so the only thing you can
        do here is delete your account. To use AgentLemon, sign out and sign in
        the normal way.
      </p>
      <DeleteAccount
        onRequested={onRequested}
        signInAgain={signInAgain}
        unavailable={<CannotDelete />}
      />
      <button
        type="button"
        onClick={() => {
          setDeleteOnly(window.sessionStorage, false)
          void signOut().catch(() => {})
        }}
        className={`${secondaryButtonClass} mt-4 w-full`}
      >
        Sign out
      </button>
    </GateShell>
  )
}
