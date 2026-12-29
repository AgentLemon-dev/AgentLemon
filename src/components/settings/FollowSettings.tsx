import { Lock } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PersonRow, type PersonInfo } from '@/components/friends/PersonRow'
import { dangerButton, primaryButton, smallButton } from '../studio/parts'
import { describeServiceError } from '@/lib/studioErrors'
import type { Follow } from '@/services/follows'

const PAGE = 20

type Load =
  { kind: 'loading' } | { kind: 'error'; text: string } | { kind: 'ready' }

/**
 * Public or private account, follow requests to approve, and who follows you.
 * A private account keeps new follows pending until you approve them.
 */
export function FollowSettings() {
  const { user } = useAuth()
  const me = user?.uid ?? ''
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [isPrivate, setIsPrivate] = useState(false)
  const [count, setCount] = useState(0)
  const [pending, setPending] = useState<Follow[]>([])
  const [followers, setFollowers] = useState<Follow[]>([])
  const [more, setMore] = useState<string | null>(null)
  const [people, setPeople] = useState<Record<string, PersonInfo>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadPeople = useCallback(async (uids: string[]) => {
    const { getProfile } = await import('@/services/profiles')
    const found = await Promise.all(
      uids.map((uid) => getProfile(uid).catch(() => null)),
    )
    setPeople((current) => {
      const next = { ...current }
      uids.forEach((uid, i) => {
        next[uid] = {
          uid,
          handle: found[i]?.handle ?? null,
          display_name: found[i]?.display_name ?? null,
        }
      })
      return next
    })
  }, [])

  useEffect(() => {
    if (!me) return
    let live = true
    import('@/services/follows')
      .then(async (f) => {
        const [priv, total, pend, active] = await Promise.all([
          f.isAccountPrivate(me),
          f.countFollowers(me),
          f.listFollowers(me, 'pending', PAGE),
          f.listFollowers(me, 'active', PAGE),
        ])
        await loadPeople(
          [...pend.items, ...active.items].map((i) => i.follower_uid),
        )
        if (!live) return
        setIsPrivate(priv)
        setCount(total)
        setPending(pend.items)
        setFollowers(active.items)
        setMore(active.items.length === PAGE ? active.cursor : null)
        setLoad({ kind: 'ready' })
      })
      .catch(
        (e) =>
          live &&
          setLoad({ kind: 'error', text: describeServiceError(e, 'load') }),
      )
    return () => {
      live = false
    }
  }, [me, loadPeople])

  async function run(key: string, action: () => Promise<void>) {
    if (busy) return
    setBusy(key)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(describeServiceError(e, 'save'))
    } finally {
      setBusy(null)
    }
  }

  const onToggle = () =>
    run('privacy', async () => {
      const f = await import('@/services/follows')
      // Move an older bio and links first, so the picture stays visible.
      if (!isPrivate && user)
        await import('@/services/profileDetails')
          .then((api) => api.getProfileDetails(user.uid))
          .catch(() => {})
      await f.setAccountPrivate(!isPrivate)
      if (isPrivate) {
        // Going public approved every pending request, including any beyond
        // the first page, so read the count again instead of adding.
        setFollowers((current) => [
          ...pending.map((p) => ({ ...p, status: 'active' as const })),
          ...current,
        ])
        setPending([])
        setCount(await f.countFollowers(me))
      }
      setIsPrivate(!isPrivate)
    })
  const onApprove = (uid: string) =>
    run(uid, async () => {
      const f = await import('@/services/follows')
      await f.approveFollower(uid)
      const item = pending.find((p) => p.follower_uid === uid)
      setPending((c) => c.filter((p) => p.follower_uid !== uid))
      if (item) setFollowers((c) => [{ ...item, status: 'active' }, ...c])
      setCount((c) => c + 1)
    })
  const onDecline = (uid: string, wasActive: boolean) =>
    run(uid, async () => {
      const f = await import('@/services/follows')
      await f.removeFollower(uid)
      setPending((c) => c.filter((p) => p.follower_uid !== uid))
      setFollowers((c) => c.filter((p) => p.follower_uid !== uid))
      if (wasActive) setCount((c) => Math.max(0, c - 1))
    })
  const onMore = () =>
    run('more', async () => {
      if (!more) return
      const f = await import('@/services/follows')
      const page = await f.listFollowers(me, 'active', PAGE, more)
      await loadPeople(page.items.map((i) => i.follower_uid))
      setFollowers((c) => [...c, ...page.items])
      setMore(page.items.length === PAGE ? page.cursor : null)
    })

  if (load.kind === 'loading')
    return (
      <p aria-busy="true" className="text-sm">
        Loading.
      </p>
    )
  if (load.kind === 'error')
    return (
      <p role="alert" className="text-danger-text">
        {load.text}
      </p>
    )

  const person = (uid: string): PersonInfo =>
    people[uid] ?? { uid, handle: null, display_name: null }

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-3">
          {isPrivate
            ? 'Your account is private. People must request to follow you, and you approve each request. Only you and followers you approved can see your bio, links, public stacks, follower list and follower count. Your name, username, picture, banner and published agents, skills and councils stay visible. Bookmarks follow their own setting, and anything you post in a public chat room stays public.'
            : 'Your account is public. Anyone signed in can follow you without asking and see your followers.'}
        </p>
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={isPrivate}
          aria-disabled={busy === 'privacy' || undefined}
          className={primaryButton}
        >
          <Lock className="size-4" aria-hidden="true" />
          {isPrivate ? 'Make my account public' : 'Make my account private'}
        </button>
        {isPrivate && (
          <p className="mt-2 text-fg-muted">
            Going public approves every request still waiting.
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="text-danger-text">
          {error}
        </p>
      )}

      {isPrivate && (
        <div>
          <h3 className="mb-1 font-semibold">
            Follow requests ({pending.length})
          </h3>
          {pending.length === 0 ? (
            <p className="text-fg-muted">No requests waiting.</p>
          ) : (
            <ul className="divide-y divide-line">
              {pending.map((p) => (
                <PersonRow key={p.id} person={person(p.follower_uid)}>
                  <button
                    type="button"
                    className={smallButton}
                    aria-disabled={busy === p.follower_uid || undefined}
                    onClick={() => onApprove(p.follower_uid)}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className={smallButton}
                    aria-disabled={busy === p.follower_uid || undefined}
                    onClick={() => onDecline(p.follower_uid, false)}
                  >
                    Decline
                  </button>
                </PersonRow>
              ))}
            </ul>
          )}
        </div>
      )}

      <div>
        <h3 className="mb-1 font-semibold">
          {count} {count === 1 ? 'follower' : 'followers'}
        </h3>
        {followers.length === 0 ? (
          <p className="text-fg-muted">Nobody follows you yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {followers.map((p) => (
              <PersonRow key={p.id} person={person(p.follower_uid)}>
                <button
                  type="button"
                  className={dangerButton}
                  aria-disabled={busy === p.follower_uid || undefined}
                  onClick={() => onDecline(p.follower_uid, true)}
                >
                  Remove
                </button>
              </PersonRow>
            ))}
          </ul>
        )}
        {more && (
          <button
            type="button"
            className={`${smallButton} mt-3`}
            onClick={onMore}
          >
            Show more
          </button>
        )}
      </div>
    </div>
  )
}
