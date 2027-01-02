import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PageShell } from '@/components/PageShell'
import { primaryButtonClass } from '@/components/ui'
import { Link } from '@/router/Router'
import { practicePeople } from './people'

const storageKey = 'agentlemon.practice.sign-in'

function savedKey() {
  try {
    return window.localStorage.getItem(storageKey) ?? ''
  } catch {
    return ''
  }
}

function takeFragment() {
  const fragment = window.location.hash.slice(1)
  if (!fragment) return null
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + window.location.search,
  )
  if (!/^[a-f0-9]{64}$/.test(fragment)) return ''
  try {
    window.localStorage.setItem(storageKey, fragment)
  } catch {
    // The buttons still work for this visit when browser storage is off.
  }
  return fragment
}

export default function PracticePage() {
  const [key, setKey] = useState(savedKey)
  useEffect(() => {
    function readFragment() {
      const fragment = takeFragment()
      if (fragment !== null) setKey(fragment)
    }
    readFragment()
    window.addEventListener('hashchange', readFragment)
    return () => window.removeEventListener('hashchange', readFragment)
  }, [])
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const { status, user, signInWithEmail, signOut, openSignIn } = useAuth()

  async function signIn(email: string, name: string) {
    setPending(true)
    setMessage('')
    try {
      if (user) await signOut()
      // Keep the URL fragment in the browser. Firebase receives a derived password.
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(key),
      )
      const password = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('')
      await signInWithEmail(email, password)
      setMessage(`Signed in as ${name}.`)
    } catch {
      setMessage(
        'Could not sign in. If the private link changed, open the new one.',
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <PageShell title="Practice site">
      <p className="mt-4 text-fg-muted">
        The practice site isn’t locked. Anyone who finds the address can open it
        and sign up. Use made-up information only.
      </p>
      {key ? (
        <>
          <h2 className="mt-7 text-lg font-semibold">
            Choose a practice person
          </h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {practicePeople.map((person) => (
              <button
                key={person.id}
                className={primaryButtonClass}
                type="button"
                disabled={pending || status === 'restoring'}
                onClick={() => void signIn(person.email, person.name)}
              >
                {person.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="mt-4 min-h-11 text-sm underline"
            onClick={() => {
              try {
                window.localStorage.removeItem(storageKey)
              } catch {
                // There may be no writable browser storage.
              }
              setKey('')
            }}
          >
            Forget the private link on this browser
          </button>
        </>
      ) : (
        <p className="mt-5">
          Open your private practice link for one-click sign-in.
        </p>
      )}
      <p className="mt-4 text-sm text-fg-muted">
        The address bar doesn’t carry the private part of the link, so copying
        it won’t work somewhere else. Open the original link once in each
        browser and on each phone.
      </p>
      <p className="mt-4" role="status">
        {message || (user && `Signed in as ${user.displayName || user.email}.`)}
      </p>
      <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2">
        {!user && (
          <button
            className="min-h-11 underline"
            type="button"
            onClick={() => openSignIn()}
          >
            Sign in or sign up
          </button>
        )}
        <Link className="inline-flex min-h-11 items-center underline" to="/">
          Browse the site
        </Link>
      </div>
    </PageShell>
  )
}
