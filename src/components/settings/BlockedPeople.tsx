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
  const [names, setNames] = useState<Record<string, string>>({})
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
          .map(
            async (uid) =>
              [uid, (await getProfile(uid).catch(() => null))?.handle] as const,
          ),
      ).then((entries) => {
        if (!active) return
        setNames(
          Object.fromEntries(
            entries.filter((entry): entry is [string, string] =>
              Boolean(entry[1]),
            ),
          ),
        )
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
        anywhere on AgentLemon, and they cannot follow you. They are not told.
        Blocking only changes what you see: public pages still show their work
        to people who are signed out, and a block does not hide you from them.
      </p>
      {!blocked.ready ? (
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
                {names[uid] ? `@${names[uid]}` : 'Loading username…'}
              </span>
              <button
                type="button"
                className={secondaryButton}
                aria-label={`Unblock ${names[uid] ?? 'this person'}`}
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
