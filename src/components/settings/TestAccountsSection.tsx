import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { testAccountId, type TestAccountMode } from '@/lib/testAccounts'
import { describeServiceError } from '@/lib/studioErrors'
import type { TestAccountEntry } from '@/services/testAccounts'
import {
  dangerButton,
  inputClass,
  primaryButton,
  smallButton,
} from '../studio/parts'

const MODES: { id: TestAccountMode; label: string; help: string }[] = [
  {
    id: 'always',
    label: 'Fresh on every sign-in',
    help: 'Profile, username, items, stack, follows and Liked list are wiped each time. The welcome pop-up and Academy show again.',
  },
  {
    id: 'once',
    label: 'Reset once, on the next sign-in',
    help: 'Same wipe, one time only. The account then goes back to normal.',
  },
]

async function api() {
  return import('@/services/testAccounts')
}

/**
 * Admin only (the tab is hidden for everyone else, and Firestore rules refuse
 * the reads and writes anyway). A listed account wipes itself in its own
 * browser at sign-in, so it always starts as a brand new account.
 */
export function TestAccountsSection() {
  const [entries, setEntries] = useState<TestAccountEntry[] | null>(null)
  const [email, setEmail] = useState('')
  const [mode, setMode] = useState<TestAccountMode>('always')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setEntries(await (await api()).listTestAccounts())
    } catch (e) {
      setError(describeServiceError(e, 'load'))
    }
  }, [])
  useEffect(() => {
    void refresh()
  }, [refresh])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      await refresh()
    } catch (e) {
      setError(describeServiceError(e, 'save'))
    } finally {
      setBusy(false)
    }
  }

  function onAdd(event: FormEvent) {
    event.preventDefault()
    if (!testAccountId(email)) {
      setError('Enter a full email address.')
      return
    }
    void run(async () => {
      await (await api()).addTestAccount(email, mode)
      setEmail('')
    })
  }

  return (
    <div className="space-y-6">
      <p className="text-fg-muted">
        A test account is wiped by its own browser the next time it signs in, so
        it always starts as a brand new account. Only emails you add here are
        ever wiped, and the email must be verified.
      </p>

      <form
        onSubmit={onAdd}
        className="space-y-3 rounded-2xl border border-line p-5"
      >
        <label className="block font-semibold" htmlFor="test-account-email">
          Add a test account
        </label>
        <input
          id="test-account-email"
          type="email"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@example.com"
          className={`${inputClass()} min-h-11`}
        />
        <fieldset className="space-y-2">
          <legend className="sr-only">When to wipe</legend>
          {MODES.map((item) => (
            <label key={item.id} className="flex items-start gap-3 py-1">
              <input
                type="radio"
                name="test-account-mode"
                checked={mode === item.id}
                onChange={() => setMode(item.id)}
                className="mt-1"
              />
              <span>
                <span className="block font-semibold">{item.label}</span>
                <span className="text-fg-muted">{item.help}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <button type="submit" disabled={busy} className={primaryButton}>
          Add test account
        </button>
      </form>

      {error && (
        <p role="alert" className="text-danger-text">
          {error}
        </p>
      )}

      <div className="rounded-2xl border border-line p-5">
        <h3 className="font-semibold">Your test accounts</h3>
        {entries === null && !error && (
          <p aria-busy="true" className="mt-2">
            Loading.
          </p>
        )}
        {entries?.length === 0 && (
          <p className="mt-2 text-fg-muted">None yet.</p>
        )}
        <ul className="mt-2 divide-y divide-line">
          {entries?.map((entry) => (
            <li
              key={entry.email}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span className="min-w-0">
                <span className="block break-all">{entry.email}</span>
                <span className="text-fg-muted">
                  {entry.mode === 'always'
                    ? 'Fresh on every sign-in'
                    : 'Waiting for its next sign-in'}
                  {' · '}
                  {entry.wiped_at
                    ? `Last wiped ${entry.wiped_at.toLocaleString()}`
                    : 'Never wiped'}
                </span>
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    (await api()).removeTestAccount(entry.email),
                  )
                }
                className={entry.mode === 'always' ? dangerButton : smallButton}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
