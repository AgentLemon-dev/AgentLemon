import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import {
  dangerButton,
  inputClass,
  secondaryButton,
} from '@/components/studio/parts'
import {
  FREEZE_NOTE_MAX,
  freezeAccount,
  listFrozen,
  resolveAccount,
  unfreezeAccount,
  type FrozenAccount,
} from '@/services/freeze'

/**
 * Admin only. Freeze locks one account out of the site and the connector at
 * once; unfreeze brings it back. The site never freezes anyone by itself.
 */
export function FreezePanel() {
  const { user } = useAuth()
  const [rows, setRows] = useState<FrozenAccount[] | null>(null)
  const [who, setWho] = useState('')
  const [note, setNote] = useState('')
  const [target, setTarget] = useState<{
    uid: string
    handle: string | null
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function load() {
    try {
      setRows(await listFrozen())
    } catch {
      setError('Could not load frozen accounts. Try again.')
      setRows((current) => current ?? [])
    }
  }
  useEffect(() => {
    void load()
  }, [])
  if (!user) return null
  const me = user.uid

  async function find(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setError('')
    setNotice('')
    setTarget(null)
    setBusy(true)
    try {
      const found = await resolveAccount(who)
      if (!found) setError('No account has that username or id.')
      else if (found.uid === me) setError('You cannot freeze your own account.')
      else setTarget(found)
    } catch {
      setError('Could not look that account up. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function freeze() {
    if (!target || busy) return
    setError('')
    setBusy(true)
    try {
      await freezeAccount(target.uid, me, note)
      setNotice(
        `${target.handle ? `@${target.handle}` : target.uid} is frozen. Posting stops now, and the sign-in is turned off within about two minutes.`,
      )
      setTarget(null)
      setWho('')
      setNote('')
      await load()
    } catch {
      // The rules refuse an admin account, so this is the likely cause.
      setError(
        'The freeze was refused. Admin accounts cannot be frozen. Otherwise try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function lift(row: FrozenAccount) {
    if (busy) return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await unfreezeAccount(row.uid)
      setRows((current) => current?.filter((r) => r.uid !== row.uid) ?? null)
      setNotice(
        `${row.handle ? `@${row.handle}` : row.uid} is unfrozen. Sign-in comes back within about 2 minutes.`,
      )
    } catch {
      setError('Could not unfreeze this account. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="freeze-heading" className="mt-6 space-y-4">
      <h2 id="freeze-heading" className="text-xl font-semibold">
        Freeze an account
      </h2>
      <p className="text-fg-muted">
        Use this for an account that is clearly a bot or an attack, not for
        someone who is only annoying (mute or ban them in Rooms instead). A
        frozen account cannot follow, chat or report at once. Its sign-in is
        turned off within about two minutes, but a page that is already open can
        keep reading, and so can the connector, until its sign-in token expires
        (up to an hour). The person can still open the site to see the notice,
        and cannot delete the account while frozen. Unfreeze undoes it.
      </p>
      <form onSubmit={find} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
          Username or account id
          <input
            className={inputClass()}
            value={who}
            onChange={(event) => setWho(event.target.value)}
            autoComplete="off"
          />
        </label>
        <button
          type="submit"
          className={secondaryButton}
          disabled={busy || !who.trim()}
        >
          Find account
        </button>
      </form>
      {target && (
        <div className="space-y-3 rounded-3xl border border-line bg-surface-2 p-4">
          <p>
            Freeze{' '}
            <strong>{target.handle ? `@${target.handle}` : target.uid}</strong>?
          </p>
          <label className="flex flex-col gap-1">
            Note they will see (optional)
            <input
              className={inputClass()}
              value={note}
              maxLength={FREEZE_NOTE_MAX}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={dangerButton}
              disabled={busy}
              onClick={() => void freeze()}
            >
              Freeze this account
            </button>
            <button
              type="button"
              className={secondaryButton}
              onClick={() => setTarget(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-danger-text">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <h3 className="text-lg font-semibold">Frozen now</h3>
      {rows === null ? (
        <p role="status">Loading…</p>
      ) : rows.length === 0 ? (
        <p>No account is frozen.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li
              key={row.uid}
              className="flex flex-wrap items-center justify-between gap-2 rounded-3xl border border-line p-4"
            >
              <div className="min-w-0">
                <p className="font-medium break-all">
                  {row.handle ? `@${row.handle}` : row.uid}
                </p>
                <p className="text-sm text-fg-muted">
                  {row.frozenAt ? row.frozenAt.toLocaleString() : ''}
                  {row.note ? ` · ${row.note}` : ''}
                </p>
              </div>
              <button
                type="button"
                className={secondaryButton}
                disabled={busy}
                onClick={() => void lift(row)}
              >
                Unfreeze
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
