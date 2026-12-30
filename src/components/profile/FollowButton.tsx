import { useCompanyOff } from '@/lib/companyLimits'
import { COMPANY_OFF_TEXT } from '@/lib/memberRules'
import { Check, Loader2, Lock, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { describeServiceError, isPermissionDenied } from '@/lib/studioErrors'
import { Link } from '@/router/Router'
import { RESERVED_HANDLES } from '@/services/profiles'
import { primaryButton, secondaryButton, textLink } from '../studio/parts'
import {
  followerCountLabel,
  followLabel,
  followTitle,
  privateNote,
} from './followState'
import { readProfileMemory } from './profileMemory'

/** Keeps the shown count in step with what the visitor just did. */
function bump(count: number | null, by: number) {
  return count === null ? null : Math.max(0, count + by)
}

type Follow = 'none' | 'pending' | 'active'
type Load =
  | { kind: 'loading' }
  | { kind: 'error'; text: string }
  | {
      kind: 'ready'
      target: string
      follow: Follow
      /** They follow me (an approved follow). With mine, that is a friendship. */
      followsMe: boolean
      /** An old friend record from before friends were mutual follows. */
      legacyFriend: boolean
      isPrivate: boolean
      /** Null when the follower count is hidden from this visitor. */
      followers: number | null
    }

/**
 * Follow, Request to follow, Requested or Following on a profile, with the
 * follower count and a private-account note. Reads happen only for a
 * signed-in visitor, so a signed-out profile still costs no Firestore reads.
 */
export function FollowButton({
  handle,
  authorUid,
  showCount = true,
  onFollowers,
}: {
  /** False when the profile header already shows the follower count. */
  showCount?: boolean
  /** Reports the follower count as it loads and changes. */
  onFollowers?: (followers: number | null) => void
  handle: string
  /** From the catalog. Null when the author has no public agents. */
  authorUid: string | null
}) {
  const { status, user, emailConfirmed } = useAuth()
  const me = user?.uid ?? null
  const mine =
    !!user &&
    (authorUid === user.uid || readProfileMemory(user.uid)?.handle === handle)
  const reserved = RESERVED_HANDLES.some((reserved) => reserved === handle)
  const active = status === 'signed-in' && !!me && !mine && !reserved
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const followOff = useCompanyOff('follow')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!active || !me) return
    let live = true
    setLoad({ kind: 'loading' })
    ;(async () => {
      const [profiles, follows] = await Promise.all([
        import('@/services/profiles'),
        import('@/services/follows'),
      ])
      const target =
        authorUid ?? (await profiles.getProfileByHandle(handle))?.uid ?? null
      if (!target) {
        if (live)
          setLoad({
            kind: 'error',
            text: `@${handle} has no account you can follow.`,
          })
        return
      }
      const [existing, theirs, legacy, isPrivate, followers] =
        await Promise.all([
          follows.getFollow(me, target),
          follows.getFollow(target, me),
          profiles.getRelationship(target).catch(() => null),

          follows.isAccountPrivate(target),
          follows.countFollowers(target).catch(() => null),
        ])
      if (live)
        setLoad({
          kind: 'ready',
          target,
          follow: existing?.status ?? 'none',
          followsMe: theirs?.status === 'active',
          legacyFriend: legacy?.status === 'accepted',
          isPrivate,
          followers,
        })
    })().catch(
      (error) =>
        live &&
        setLoad({ kind: 'error', text: describeServiceError(error, 'load') }),
    )
    return () => {
      live = false
    }
  }, [active, me, authorUid, handle])

  const followersNow = load.kind === 'ready' ? load.followers : null
  useEffect(() => {
    onFollowers?.(followersNow)
  }, [followersNow, onFollowers])

  if (!active) return null
  if (load.kind === 'loading')
    return (
      <p aria-busy="true" className="text-sm text-fg-muted">
        Loading follow options.
      </p>
    )
  if (load.kind === 'error')
    return (
      <p role="status" className="text-sm text-fg">
        {load.text}
      </p>
    )

  const ready = load
  async function onPress() {
    if (!user || busy) return
    setMessage(null)
    if (ready.legacyFriend) {
      // An old friendship ends with its record, plus any follow I hold.
      setBusy(true)
      try {
        const [profiles, follows] = await Promise.all([
          import('@/services/profiles'),
          import('@/services/follows'),
        ])
        await profiles.removeFriendship(ready.target)
        if (ready.follow !== 'none') await follows.unfollowUser(ready.target)
        setLoad({ ...ready, follow: 'none', legacyFriend: false })
      } catch {
        setMessage('Could not update. Try again.')
      } finally {
        setBusy(false)
      }
      return
    }
    if (ready.follow === 'none' && followOff) {
      setMessage(COMPANY_OFF_TEXT)
      return
    }
    setBusy(true)
    if (ready.follow === 'none' && !(await emailConfirmed())) {
      setBusy(false)
      setMessage(
        'Confirm your email first. Following unlocks once it is confirmed.',
      )
      return
    }
    try {
      const follows = await import('@/services/follows')
      if (ready.follow === 'none') {
        const result = await follows.followUser(ready.target)
        setLoad({
          ...ready,
          follow: result,
          followers: bump(ready.followers, result === 'active' ? 1 : 0),
        })
        if (result === 'pending')
          setMessage(`Request sent. @${handle} has to approve it.`)
      } else {
        await follows.unfollowUser(ready.target)
        setLoad({
          ...ready,
          follow: 'none',
          legacyFriend: false,
          followers: bump(ready.followers, ready.follow === 'active' ? -1 : 0),
        })
      }
    } catch (error) {
      setMessage(
        isPermissionDenied(error)
          ? 'You cannot follow this account right now. If your email is confirmed, the owner may have blocked you.'
          : 'Could not update. Try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  const friends =
    ready.legacyFriend || (ready.follow === 'active' && ready.followsMe)
  const label = friends
    ? 'Friends'
    : followLabel(ready.follow, ready.isPrivate, ready.followsMe)
  const title = friends
    ? followTitle('active', true)
    : followTitle(ready.follow, ready.followsMe)
  const note = privateNote(ready.isPrivate, ready.followers)

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={onPress}
          title={title}
          aria-disabled={busy || undefined}
          className={
            ready.follow === 'none' && !ready.legacyFriend
              ? primaryButton
              : secondaryButton
          }
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : ready.follow === 'active' || ready.legacyFriend ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <UserPlus className="size-4" aria-hidden="true" />
          )}
          {label}
        </button>
        {showCount && ready.followers !== null && (
          <span className="text-sm text-fg-muted">
            <span className="font-semibold text-fg">{ready.followers}</span>{' '}
            {followerCountLabel(ready.followers)}
          </span>
        )}
      </div>
      {note && (
        <p className="flex items-center gap-1.5 text-sm text-fg-muted">
          <Lock className="size-4 shrink-0" aria-hidden="true" />
          {note}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-fg">
          {message}{' '}
          {message.startsWith('Confirm') && (
            <Link to="/settings" className={textLink}>
              Open Settings
            </Link>
          )}
        </p>
      )}
    </div>
  )
}
