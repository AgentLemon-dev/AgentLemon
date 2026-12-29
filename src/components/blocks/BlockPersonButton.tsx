import { useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { ChatDialog } from '@/components/chat/ChatDialog'
import { primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import { isOfficialAccount, useIsBlocked } from '@/lib/blockedUsers'

/**
 * "Block" (or "Unblock") for one person, wherever they appear: a profile, an
 * item, a comment. Blocking asks first, because it hides them everywhere.
 * Give the id when you have it, else the username.
 */
export function BlockPersonButton({
  uid,
  handle,
  className,
  label = 'Block',
  resolveUid,
}: {
  uid?: string | null
  handle?: string | null
  className?: string
  label?: string
  /**
   * Finds the person when only a record of theirs is at hand (a comment). The
   * username then only names them in the question, and is never looked up.
   */
  resolveUid?: () => Promise<string | null>
}) {
  const { status, user } = useAuth()
  // A record found by `resolveUid` is only on screen while not blocked.
  const blocked = useIsBlocked(resolveUid ? {} : { uid, handle })
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const me = status === 'signed-in' && user ? user.uid : null
  if (!me || uid === me || !(uid || handle)) return null
  if (isOfficialAccount({ uid, handle })) return null
  const name = handle ? `@${handle}` : 'this person'

  async function unblock() {
    if (!me || !uid) return
    setBusy(true)
    setError('')
    try {
      const { unblockPerson } = await import('@/services/blockSync')
      await unblockPerson(me, uid)
    } catch {
      setError('Could not unblock. Try again.')
    } finally {
      setBusy(false)
    }
  }

  async function block() {
    if (!me) return
    setBusy(true)
    setError('')
    try {
      const { blockPerson } = await import('@/services/blockSync')
      if (resolveUid) {
        const found = await resolveUid()
        if (!found) throw new Error('That person could not be found.')
        await blockPerson(me, { uid: found })
      } else await blockPerson(me, { uid, handle })
      setOpen(false)
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message.startsWith('That person')
          ? caught.message
          : 'Could not block. Try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  if (blocked)
    return (
      <button
        type="button"
        className={className}
        disabled={busy || !uid}
        onClick={() => void unblock()}
      >
        Unblock{handle ? ` @${handle}` : ''}
      </button>
    )

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          setError('')
          setOpen(true)
        }}
      >
        {label}
      </button>
      {open && (
        <ChatDialog
          title={`Block ${name}?`}
          close={() => setOpen(false)}
          busy={busy}
        >
          <p>
            You will stop seeing {name}’s items, comments and chat messages
            across AgentLemon. You stop following them, and they can no longer
            follow you. They are not told.
          </p>
          <p className="mt-3 text-fg-muted">
            You can undo this any time in Settings under Blocked people. A block
            only changes what you see: pages stay public for people who are
            signed out.
          </p>
          {error && (
            <p className="mt-3 text-danger-text" role="alert">
              {error}
            </p>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className={secondaryButtonClass}
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              disabled={busy}
              onClick={() => void block()}
            >
              {busy ? 'Blocking…' : 'Block'}
            </button>
          </div>
        </ChatDialog>
      )}
    </>
  )
}
