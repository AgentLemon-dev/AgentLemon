import { useEffect, useRef, useState } from 'react'
import { ConnectTermsNote } from '@/components/legal/LegalNotes'
import SignInDialog from '@/components/auth/SignInDialog'
import { PageShell } from '@/components/PageShell'
import { primaryButton, secondaryButton } from '@/components/studio/parts'
import { READ, WRITE } from '@/services/connectorConfig'
import { describeAuthError } from '@/auth/authErrors'
import { withAuthDeadline } from '@/auth/authDeadline'
import {
  clearConnectRedirect,
  connectorConsent,
  finishConnectorConsent,
  freshConnectorSession,
  peekConnectRedirect,
  type ConsentDetails,
} from '@/services/connectorConsent'

export default function ConnectPage() {
  const r = useRef<string | null>(null)
  // Back from a Google redirect started on this page in this tab.
  const [resume] = useState(peekConnectRedirect)
  const [session] = useState(() => freshConnectorSession(resume))
  const [finishing, setFinishing] = useState(false)
  const [details, setDetails] = useState<ConsentDetails | null>(null)
  const [save, setSave] = useState(true)
  const [signIn, setSignIn] = useState(false)
  const [email, setEmail] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  useEffect(() => {
    if (r.current === null) {
      r.current =
        new URLSearchParams(window.location.hash.slice(1)).get('r') ?? ''
      if (resume && !r.current) {
        r.current = resume.r
        setSave(resume.save)
      }
      if (window.location.hash)
        history.replaceState(
          history.state,
          '',
          window.location.pathname + window.location.search,
        )
    }
    let mounted = true
    const load = r.current
      ? connectorConsent<ConsentDetails>('describe', { r: r.current })
      : Promise.reject(
          new Error(
            'Open this page from your AI app to connect to AgentLemon.',
          ),
        )
    // Finish only the redirect this ticket started; a newer link drops it.
    const finish = resume && resume.r === r.current ? resume : null
    if (resume && !finish) clearConnectRedirect()
    if (finish) {
      setFinishing(true)
      withAuthDeadline(session.completeRedirect)
        .then((user) => {
          if (mounted && user) setEmail(user.email ?? 'Your AgentLemon account')
        })
        .catch((error: unknown) => {
          if (mounted) setError(describeAuthError(error, 'google'))
        })
        .finally(() => {
          clearConnectRedirect()
          if (mounted) setFinishing(false)
        })
    }
    load
      .then((value) => {
        if (mounted) setDetails(value)
      })
      .catch((error: unknown) => {
        if (mounted)
          setError(
            error instanceof Error
              ? error.message
              : 'Could not load the connection request.',
          )
      })
    return () => {
      mounted = false
      void session.close()
    }
  }, [session, resume])

  async function returnToApp(step: 'complete' | 'deny') {
    if (pending) return
    setPending(true)
    setError('')
    try {
      const refresh_token = session.refreshToken()
      if (step === 'complete' && !refresh_token)
        throw new Error('Sign in again before allowing access.')
      const scopes =
        save && details?.scopes.includes(WRITE) ? [READ, WRITE] : [READ]
      // Best effort: if it fails, the site asks them on their next visit.
      if (step === 'complete')
        await withAuthDeadline(() => session.recordAgreement()).catch(() => {})
      const { finish } = await connectorConsent<{ finish: string }>(step, {
        r: r.current,
        ...(step === 'complete' && { refresh_token, scopes }),
      })
      void session.close()
      setEmail(null)
      finishConnectorConsent(finish)
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not return to your AI app.',
      )
      setPending(false)
    }
  }

  return (
    <PageShell title="Connect to AgentLemon">
      {error && (
        <p role="alert" className="mb-4 text-danger-text">
          {error}
        </p>
      )}
      {!details && !error && <p role="status">Loading connection request…</p>}
      {details && (
        <div className="space-y-4">
          <p>
            <strong>{details.host}</strong> is requesting access to your
            AgentLemon account.
          </p>
          {details.name && (
            <p className="text-sm">Name provided by the app: {details.name}</p>
          )}
          {details.loopback && (
            <p className="warning-tint rounded-xl p-3">
              This sends access to an app on this computer. Continue only if you
              started the connection there.
            </p>
          )}
          <p>Read your items and items shared with you that you can access.</p>
          {details.scopes.includes(WRITE) && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={save}
                disabled={pending}
                onChange={(event) => setSave(event.target.checked)}
              />{' '}
              Allow the app to save private items to your account.
            </label>
          )}
          {email && (
            <p>
              Signed in as <strong>{email}</strong>.
            </p>
          )}
          {finishing && !email && (
            <p role="status">Finishing Google sign-in…</p>
          )}
          {email && <ConnectTermsNote />}
          <div className="flex flex-wrap gap-2">
            {email ? (
              <button
                type="button"
                className={primaryButton}
                disabled={pending}
                onClick={() => void returnToApp('complete')}
              >
                Allow
              </button>
            ) : (
              <button
                type="button"
                className={primaryButton}
                disabled={pending || finishing}
                onClick={() => setSignIn(true)}
              >
                Sign in
              </button>
            )}
            <button
              type="button"
              className={secondaryButton}
              disabled={pending}
              onClick={() => void returnToApp('deny')}
            >
              Cancel
            </button>
            {pending && (
              <span role="status" className="self-center">
                Returning to your app…
              </span>
            )}
          </div>
        </div>
      )}
      {signIn && (
        <SignInDialog
          isolated={{
            prepare: session.prepare,
            onSignedIn: (user) => {
              setEmail(user.email ?? 'Your AgentLemon account')
              setSignIn(false)
            },
            onTimeout: () => void session.close(),
            dismiss: () => {
              setSignIn(false)
              void session.close()
            },
            signInWithEmail: session.signInWithEmail,
            signInWithGoogle: (options) =>
              session.signInWithGoogle({
                redirect: options?.redirect,
                r: r.current ?? '',
                save,
              }),
          }}
        />
      )}
    </PageShell>
  )
}
