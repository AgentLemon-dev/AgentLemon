import { Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import {
  CONFIRM_WORD,
  REQUESTED_FLAG,
  confirmed,
  signedInRecently,
} from '@/lib/accountDeletion'
import { clearBrowserMemory } from '@/lib/testAccounts'
import { useOfficialUid } from '@/lib/useOfficialUid'
import { dangerButton, inputClass, secondaryButton } from '../studio/parts'

type Phase = 'idle' | 'confirming' | 'working'

/**
 * The Delete account block of Settings, Account. Nothing is removed in the
 * browser: it files one request and signs out, and a scheduled job erases the
 * account within a day.
 */
export function DeleteAccount({
  onRequested,
  signInAgain,
  unavailable,
}: {
  /** Called once the request is in, just before signing out. */
  onRequested?: () => void
  /**
   * For someone who has not accepted the Terms: a fresh sign-in that does not
   * ask them to. Without it, "sign in again" means the normal way.
   */
  signInAgain?: () => void
  /**
   * Shown for an account that cannot be erased from here, where someone asked
   * to delete and must get an answer. Without it the block stays hidden.
   */
  unavailable?: ReactNode
} = {}) {
  const { user, signOut } = useAuth()
  const [phase, setPhase] = useState<Phase>('idle')
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Admin accounts cannot be erased from here (the job and the rules refuse
  // them too). Hidden until we know, so it never flashes up for an admin.
  const [admin, setAdmin] = useState<boolean | null>(null)
  const uid = user?.uid ?? null
  // The official AgentLemon account is never deleted (README section 4,
  // proposed 2026-12-27). Hidden until the setting is read.
  const officialUid = useOfficialUid(!!user)
  useEffect(() => {
    if (!uid) return
    let active = true
    import('@/services/agents')
      .then((m) => m.isCurrentUserAdmin())
      .then((value) => active && setAdmin(value))
      .catch(() => active && setAdmin(false))
    return () => {
      active = false
    }
  }, [uid])
  if (!user) return null
  if (admin === null || officialUid === undefined)
    return unavailable ? (
      <p role="status" className="mt-4 text-sm text-fg-muted">
        Checking this account…
      </p>
    ) : null
  if (admin || officialUid === user.uid) return <>{unavailable}</>

  const fresh = signedInRecently(user.signedInAt)

  async function submit() {
    if (!user || phase === 'working' || !confirmed(typed)) return
    setPhase('working')
    setError(null)
    try {
      const { requestAccountDeletion } =
        await import('@/services/accountDeletion')
      await requestAccountDeletion()
    } catch {
      setError(
        signInAgain
          ? 'Could not send the request. Sign out, choose "Sign in without agreeing", and try once more.'
          : 'Could not send the request. Sign out, sign in again, and try once more.',
      )
      setPhase('confirming')
      return
    }
    try {
      sessionStorage.setItem(REQUESTED_FLAG, '1')
    } catch {
      /* The page still signs out; it only misses the confirmation note. */
    }
    clearBrowserMemory(user.uid)
    onRequested?.()
    try {
      await signOut()
    } catch {
      setPhase('confirming')
      setError(
        'Your request was sent, but we could not sign you out. Sign out yourself.',
      )
    }
  }

  return (
    <div className="mt-10 max-w-xl border-t border-line pt-6">
      <h3 className="text-base font-semibold text-fg">Delete your account</h3>
      <p className="mt-2 text-fg-muted">
        This erases your sign-in, your profile, every item you made and its old
        versions, your comments and room messages, your votes, Liked list,
        bookmarks, follows and connected AI apps. There is no way to get it
        back.
      </p>
      <p className="mt-2 text-fg-muted">
        It finishes within a day. Copies in our weekly backups are removed
        within 30 days. We keep your account ID on a list, with nothing else
        attached, so restoring a backup cannot bring your account back. Copies
        other people saved of your items stay with them. Reports you sent
        through Report content while signed in stay, without your account,
        contact email or typed signature. Files you added to a company workspace
        stay with the company. An active chat ban is kept as a scrambled copy of
        your email.
      </p>

      {phase === 'idle' && (
        <button
          type="button"
          onClick={() => setPhase('confirming')}
          className={`${dangerButton} mt-4`}
        >
          <Trash2 className="size-4" aria-hidden="true" />
          Delete my account
        </button>
      )}

      {phase !== 'idle' && !fresh && (
        <div className="mt-4" role="status">
          <p>
            For your safety, sign in again first. You signed in more than ten
            minutes ago.{' '}
            {signInAgain
              ? 'You will not be asked to accept the Terms.'
              : 'Sign out, sign back in, then return here.'}
          </p>
          <button
            type="button"
            onClick={signInAgain ?? (() => signOut().catch(() => {}))}
            className={`${secondaryButton} mt-3`}
          >
            {signInAgain ? 'Sign in again' : 'Sign out'}
          </button>
        </div>
      )}

      {phase !== 'idle' && fresh && (
        <form
          className="mt-4 space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <label className="block">
            <span className="mb-1 block font-medium text-fg">
              Type {CONFIRM_WORD} to confirm
            </span>
            <input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              disabled={phase === 'working'}
              className={`${inputClass()} h-11 max-w-xs`}
            />
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={!confirmed(typed) || phase === 'working'}
              className={dangerButton}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              {phase === 'working' ? 'Deleting' : 'Delete my account for good'}
            </button>
            <button
              type="button"
              disabled={phase === 'working'}
              onClick={() => {
                setPhase('idle')
                setTyped('')
                setError(null)
              }}
              className={secondaryButton}
            >
              Keep my account
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-3 text-danger-text">
          {error}
        </p>
      )}
    </div>
  )
}
