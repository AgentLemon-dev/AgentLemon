import { useCallback, useEffect, useState } from 'react'
import { useBlockedUsers } from '@/lib/blockedUsers'
import { useAuth } from '@/auth/AuthProvider'
import { PersonRow, type PersonInfo } from '@/components/friends/PersonRow'
import RequireAccount from '@/components/RequireAccount'
import { PageShell } from '@/components/PageShell'
import { dangerButton, smallButton } from '@/components/studio/parts'
import { cn } from '@/components/ui'
import { describeServiceError } from '@/lib/studioErrors'
import { Link, useRoute } from '@/router/Router'
import {
  listFollowers,
  listFollowing,
  removeFollower,
  unfollowUser,
} from '@/services/follows'
import { getProfile } from '@/services/profiles'

type Tab = 'followers' | 'following'

export default function ConnectionsPage() {
  return (
    <RequireAccount
      title="Followers and following"
      purpose="Sign in to see who follows you and who you follow."
      reason="Sign in to see your followers."
    >
      <PageShell title="Followers and following">
        <Connections />
      </PageShell>
    </RequireAccount>
  )
}

function Connections() {
  const { user } = useAuth()
  const { location, go } = useRoute()
  const me = user?.uid ?? ''
  const tab: Tab =
    new URLSearchParams(location.search).get('tab') === 'following'
      ? 'following'
      : 'followers'
  const [allUids, setUids] = useState<string[]>([])
  const blockedUsers = useBlockedUsers()
  const uids = allUids.filter((uid) => !blockedUsers.uids.has(uid))
  const [people, setPeople] = useState<Record<string, PersonInfo>>({})
  const [cursor, setCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busyUid, setBusyUid] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)

  const loadPage = useCallback(
    async (which: Tab, after?: string) => {
      const page =
        which === 'followers'
          ? await listFollowers(me, 'active', 50, after)
          : await listFollowing('active', 50, after)
      const ids = page.items.map((item) =>
        which === 'followers' ? item.follower_uid : item.target_uid,
      )
      setUids((current) => (after ? [...new Set([...current, ...ids])] : ids))
      setCursor(page.items.length === 50 ? page.cursor : null)
      const found = await Promise.all(
        ids.map((uid) => getProfile(uid).catch(() => null)),
      )
      setPeople((current) => {
        const next = { ...current }
        ids.forEach((uid, index) => {
          next[uid] = {
            uid,
            handle: found[index]?.handle ?? null,
            display_name: found[index]?.display_name ?? null,
          }
        })
        return next
      })
    },
    [me],
  )

  useEffect(() => {
    if (!me) return
    let active = true
    setLoading(true)
    setError(null)
    setUids([])
    setConfirm(null)
    loadPage(tab)
      .catch((e) => active && setError(describeServiceError(e, 'list')))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [me, tab, loadPage])

  async function end(uid: string) {
    if (busyUid) return
    setBusyUid(uid)
    setError(null)
    try {
      if (tab === 'followers') await removeFollower(uid)
      else await unfollowUser(uid)
      setUids((current) => current.filter((item) => item !== uid))
      setConfirm(null)
    } catch (e) {
      setError(describeServiceError(e, 'save'))
    } finally {
      setBusyUid(null)
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'followers', label: 'Followers' },
    { id: 'following', label: 'Following' },
  ]
  const verb = tab === 'followers' ? 'Remove' : 'Unfollow'

  return (
    <div className="mt-6 text-sm">
      <div
        role="tablist"
        aria-label="Followers or following"
        className="flex gap-2"
      >
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => go(`/connections?tab=${item.id}`, { replace: true })}
            className={cn(
              'h-10 rounded-full px-4 font-medium',
              tab === item.id
                ? 'bg-accent text-accent-ink'
                : 'bg-surface-2 text-fg hover:bg-surface',
            )}
          >
            {item.label}
          </button>
        ))}
        <Link
          to="/find-people"
          className={cn(smallButton, 'ml-auto h-10 self-center')}
        >
          Find people
        </Link>
      </div>
      {error && (
        <p role="alert" className="mt-4 text-danger-text">
          {error}
        </p>
      )}
      {loading ? (
        <p aria-busy="true" className="mt-4">
          Loading.
        </p>
      ) : uids.length === 0 ? (
        <p className="mt-4">
          {tab === 'followers'
            ? 'No one follows you yet.'
            : 'You are not following anyone yet.'}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {uids.map((uid) => {
            const person = people[uid] ?? {
              uid,
              handle: null,
              display_name: null,
            }
            const name = person.handle ? `@${person.handle}` : 'this person'
            return (
              <PersonRow key={uid} person={person}>
                {confirm === uid ? (
                  <>
                    <span className="text-fg">
                      {verb} {name}?
                    </span>
                    <button
                      type="button"
                      onClick={() => void end(uid)}
                      aria-disabled={busyUid === uid || undefined}
                      className={cn(dangerButton, 'h-9 px-3 text-xs')}
                    >
                      {verb}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirm(null)}
                      className={smallButton}
                    >
                      Keep
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirm(uid)}
                    aria-label={`${verb} ${name}`}
                    className={smallButton}
                  >
                    {verb}
                  </button>
                )}
              </PersonRow>
            )
          })}
        </ul>
      )}
      {cursor && !loading && (
        <button
          type="button"
          onClick={() =>
            void loadPage(tab, cursor).catch((e) =>
              setError(describeServiceError(e, 'list')),
            )
          }
          className={cn(smallButton, 'mt-4')}
        >
          Load more
        </button>
      )}
    </div>
  )
}
