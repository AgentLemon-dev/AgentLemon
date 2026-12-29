import { useEffect, useState } from 'react'
import { secondaryButton } from '@/components/studio/parts'
import { setChatBlock } from '@/services/chat'
import { getProfile } from '@/services/profiles'
import { ChatDialog } from './ChatDialog'

export function ChatBlocks({
  uid,
  blocked,
  close,
}: {
  uid: string
  blocked: string[]
  close: () => void
}) {
  const [handles, setHandles] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    Promise.all(
      blocked.map(
        async (uid) =>
          [
            uid,
            (await getProfile(uid).catch(() => null))?.handle ?? uid,
          ] as const,
      ),
    ).then((entries) => {
      if (active) setHandles(Object.fromEntries(entries))
    })
    return () => {
      active = false
    }
  }, [blocked])

  async function unblock(user: string) {
    setError('')
    setBusy(user)
    try {
      await setChatBlock(uid, user, false)
    } catch {
      setError('Could not unblock this user. Try again.')
    } finally {
      setBusy(null)
    }
  }
  return (
    <ChatDialog title="Blocked users" close={close} busy={busy !== null}>
      <p className="mb-3 text-fg-muted">
        Blocking applies across AgentLemon, not only in rooms.
      </p>
      {!blocked.length ? (
        <p>You haven’t blocked anyone.</p>
      ) : (
        <ul className="space-y-2">
          {blocked.map((user) => (
            <li key={user} className="flex items-center justify-between gap-3">
              <span className="min-w-0 break-all">
                {handles[user] ? `@${handles[user]}` : 'Loading username…'}
              </span>
              <button
                type="button"
                className={secondaryButton}
                aria-label={`Unblock ${handles[user] ?? 'user'}`}
                disabled={busy !== null}
                onClick={() => void unblock(user)}
              >
                Unblock
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="mt-3 text-danger-text" role="alert">
          {error}
        </p>
      )}
    </ChatDialog>
  )
}
