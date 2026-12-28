import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { secondaryButton } from '@/components/studio/parts'
import { useBlockedUsers } from '@/lib/blockedUsers'

/**
 * Everyone the signed-in person has blocked, from Rooms or anywhere else on the
 * site (one list), with a way to undo each block.
 */
export function BlockedPeople() {
  const { user } = useAuth()
  const me = user?.uid ?? ''
  const blocked = useBlockedUsers()
  // A username, or null when the account no longer has a profile.
  const [names, setNames] = useState<Record<string, string | null>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const uids = [...blocked.uids].sort()
  const key = uids.join(',')

  useEffect(() => {
    let active = true
    import('@/services/profiles').then(({ getProfile }) =>
      Promise.all(
        key
          .split(',')
          .filter(Boolean)
          .map((uid) =>
            getProfile(uid).then(
              (profile) => [uid, profile?.handle ?? null] as const,
              // Not read: leave it loading rather than call the account deleted.
              () => null,
            ),
          ),
      ).then((entries) => {
        if (!active) return
        setNames(Object.fromEntries(entries.filter((entry) => entry !== null)))
      }),
    )
    return () => {
      active = false
    }
  }, [key])

  async function unblock(uid: string) {
    setError('')
    setBusy(uid)
    try {
      const { unblockPerson } = await import('@/services/blockSync')
      await unblockPerson(me, uid)
    } catch {
      setError('Could not unblock this person. Try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-fg-muted">
        You do not see blocked people’s items, comments or chat messages
        anywhere on AgentLemon, and they cannot follow you. Blocking also
        unfollows them. They are not told. Blocking only changes what you see:
        public pages still show their work to people who are signed out, and a
        block does not hide you from them.
      </p>
      {blocked.failed ? (
        <p role="alert" className="text-danger-text">
          Your blocked people could not be loaded, so nobody is hidden right
          now. Check your connection and reload the page.
        </p>
      ) : !blocked.ready ? (
        <p aria-busy="true">Loading your blocked people.</p>
      ) : uids.length === 0 ? (
        <p>You have not blocked anyone.</p>
      ) : (
        <ul className="max-w-xl divide-y divide-line rounded-2xl border border-line">
          {uids.map((uid) => (
            <li
              key={uid}
              className="flex items-center justify-between gap-3 px-4 py-3"
            >
              <span className="min-w-0 break-all font-medium text-fg">
                {names[uid]
                  ? `@${names[uid]}`
                  : names[uid] === null
                    ? 'Deleted account'
                    : 'Loading username…'}
              </span>
              <button
                type="button"
                className={secondaryButton}
                aria-label={`Unblock ${names[uid] ?? (names[uid] === null ? 'deleted account' : 'this person')}`}
                disabled={busy !== null}
                onClick={() => void unblock(uid)}
              >
                Unblock
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="text-danger-text" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
