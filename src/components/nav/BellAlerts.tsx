import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  findSavedUpdates,
  FOLLOWERS_SEEN_KEY,
  findNewFollowers,
  followRequestAlerts,
  markSeen,
  stampFirstSeen,
  type BellAlert,
  type FollowRequestAlert,
  type NewFollowersAlert,
  type SavedVersionAlert,
  type BellSeenDoc,
  type PublicItem,
} from '@/lib/bellAlerts'
import { agentRepository } from '@/lib/agentRepository'
import { latest } from '@/lib/liveCatalog'
import { isBlockedUser, useBlockedUsers } from '@/lib/blockedUsers'
import { skillRepository } from '@/lib/skillRepository'
import { Link } from '@/router/Router'

interface Person {
  handle: string | null
  name: string | null
}

/** What the pin check found: which items are pinned, and the id of each pin alert. */
export interface PinInfo {
  keys: ReadonlySet<string>
  /** `<pin key>@<version>` for every pin that has a notice. */
  alertIds: readonly string[]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Alerts that do not come from stack pins: new versions of Saved items and
 * follow requests. Each source fails on its own, so a failed read never hides
 * the others. It also stamps when each alert (pins included) was first shown,
 * in the person's own `bell_seen` document, so the bell can list newest first.
 */
export function useBellAlerts(uid: string, pins: PinInfo | null) {
  const [alerts, setAlerts] = useState<BellAlert[]>([])
  const [pinAt, setPinAt] = useState<Record<string, string>>({})
  const [people, setPeople] = useState<Record<string, Person>>({})
  const record = useRef<BellSeenDoc | null>(null)

  const persist = useCallback(async (next: BellSeenDoc) => {
    const before = record.current
    if (
      before &&
      same(before.saved, next.saved) &&
      same(before.first_seen, next.first_seen)
    )
      return
    record.current = next
    try {
      await (
        await (await import('@/services/bellSeen')).bellSeenStore()
      ).save(next)
    } catch {
      /* the alerts still show; they are stamped again next visit */
    }
  }, [])

  useEffect(() => {
    if (!pins) return
    let live = true
    void (async () => {
      const now = new Date()
      const doc: BellSeenDoc | null = await (async () => {
        try {
          return await (
            await (await import('@/services/bellSeen')).bellSeenStore()
          ).load()
        } catch {
          return null
        }
      })()
      record.current = doc
      const found: BellAlert[] = []
      let saved = doc?.saved ?? {}
      try {
        const { getProfileSaves } = await import('@/services/profileSaves')
        const saves = await getProfileSaves(uid)
        const keys = (saves?.items ?? []).filter(
          (key) => !key.startsWith('council:'),
        )
        // Nothing liked: forget old versions, so liking again starts fresh.
        if (saves && keys.length === 0) saved = {}
        if (keys.length > 0 && doc) {
          const [skills, agents] = await Promise.all([
            skillRepository.listSkills(),
            agentRepository.listAgents(),
          ])
          if (skills.state !== 'error') {
            const current = new Map<string, PublicItem>()
            for (const s of await latest('skills', skills.skills))
              current.set(`skill:${s.id}`, {
                version: s.version,
                name: s.name,
                author: s.author.handle,
                authorUid: s.author.uid,
                updated: s.stats.updated_at,
              })
            for (const a of await latest('agents', agents))
              current.set(`agent:${a.id}`, {
                version: a.version,
                name: a.name,
                author: a.author.handle,
                authorUid: a.author.uid,
                updated: a.stats.updated_at,
              })
            const result = findSavedUpdates(keys, current, saved, pins.keys)
            saved = result.seen
            found.push(...result.alerts)
          }
        }
      } catch {
        /* saved items could not be checked; follow requests still show */
      }
      const requests: { uid: string; at: string }[] = []
      try {
        const f = await import('@/services/follows')
        const page = await f.listFollowers(uid, 'pending', 20)
        const { getProfile } = await import('@/services/profiles')
        const uids = page.items.map((item) => item.follower_uid)
        const profiles = await Promise.all(
          uids.map((id) => getProfile(id).catch(() => null)),
        )
        page.items.forEach((item) => {
          const made = item.created_at?.toDate?.()
          requests.push({
            uid: item.follower_uid,
            at: made ? made.toISOString() : now.toISOString(),
          })
        })
        if (live)
          setPeople(
            Object.fromEntries(
              uids.map((id, i) => [
                id,
                {
                  handle: profiles[i]?.handle ?? null,
                  name: profiles[i]?.display_name ?? null,
                },
              ]),
            ),
          )
      } catch {
        /* follow requests could not be checked */
      }
      let newFollowers: NewFollowersAlert | null = null
      let followersMark = doc?.first_seen[FOLLOWERS_SEEN_KEY]
      try {
        const f = await import('@/services/follows')
        // Private accounts already get a request for each follower.
        if (doc && !(await f.isAccountPrivate(uid))) {
          const page = await f.listFollowers(uid, 'active', 20)
          const result = findNewFollowers(
            page.items.flatMap((item) => {
              const made = item.created_at?.toDate?.()
              return made
                ? [{ uid: item.follower_uid, at: made.toISOString() }]
                : []
            }),
            followersMark,
          )
          newFollowers = result.alert
          followersMark = result.mark
          const { getProfile } = await import('@/services/profiles')
          const named = await Promise.all(
            (result.alert?.uids ?? []).map((id) =>
              getProfile(id)
                .then((p) => ({
                  id,
                  handle: p?.handle ?? null,
                  name: p?.display_name ?? null,
                }))
                .catch(() => null),
            ),
          )
          if (live)
            setPeople((current) => ({
              ...current,
              ...Object.fromEntries(
                named.flatMap((n) =>
                  n ? [[n.id, { handle: n.handle, name: n.name }]] : [],
                ),
              ),
            }))
        }
      } catch {
        /* new followers could not be checked */
      }
      const ids = [
        ...found.map((alert) =>
          alert.kind === 'saved-version' ? `${alert.key}@${alert.to}` : '',
        ),
        ...pins.alertIds,
      ].filter(Boolean)
      const stamped = stampFirstSeen(doc?.first_seen ?? {}, ids, now)
      if (followersMark) stamped.first[FOLLOWERS_SEEN_KEY] = followersMark
      const withTime = found.map((alert) =>
        alert.kind === 'saved-version'
          ? {
              ...alert,
              at:
                alert.at ||
                (stamped.at[`${alert.key}@${alert.to}`] ?? now.toISOString()),
            }
          : alert,
      )
      if (doc)
        void persist({
          ...doc,
          saved,
          first_seen: stamped.first,
          updated_at: now.toISOString(),
        })
      if (live) {
        setPinAt(stamped.at)
        setAlerts([
          ...withTime,
          ...followRequestAlerts(requests),
          ...(newFollowers ? [newFollowers] : []),
        ])
      }
    })()
    return () => {
      live = false
    }
  }, [uid, pins, persist])

  const remove = useCallback((key: string) => {
    setAlerts((list) => list.filter((alert) => alert.key !== key))
  }, [])

  const dismissFollowers = useCallback(
    (alert: NewFollowersAlert) => {
      const doc = record.current
      if (doc)
        void persist({
          ...doc,
          first_seen: { ...doc.first_seen, [FOLLOWERS_SEEN_KEY]: alert.at },
          updated_at: new Date().toISOString(),
        })
      remove(alert.key)
    },
    [persist, remove],
  )

  const dismissSaved = useCallback(
    (alert: SavedVersionAlert) => {
      const doc = record.current
      if (doc)
        void persist({
          ...doc,
          saved: markSeen(doc.saved, alert),
          updated_at: new Date().toISOString(),
        })
      remove(alert.key)
    },
    [persist, remove],
  )

  // Nothing from someone the person has blocked.
  const blocked = useBlockedUsers()
  const shown = useMemo(
    () =>
      alerts.filter(
        (alert) =>
          alert.kind !== 'saved-version' ||
          !isBlockedUser(blocked, {
            uid: alert.authorUid,
            handle: alert.author,
          }),
      ),
    [alerts, blocked],
  )

  return {
    alerts: shown,
    pinAt,
    people,
    remove,
    dismissSaved,
    dismissFollowers,
  }
}

const pill =
  'inline-flex h-9 items-center whitespace-nowrap rounded-full bg-surface-2 px-3.5 text-[13px] font-semibold'
const primary =
  'inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-accent px-3.5 text-[13px] font-semibold text-accent-ink'

/** A liked item was updated. It follows the author, so nothing to choose. */
export function SavedAlertRow({
  alert,
  onDismiss,
  onNavigate,
}: {
  alert: SavedVersionAlert
  onDismiss: (alert: SavedVersionAlert) => void
  onNavigate: () => void
}) {
  return (
    <li className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0 max-md:rounded-2xl max-md:border-0 max-md:bg-surface">
      <p className="[overflow-wrap:anywhere]">
        <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
          {alert.itemKind}
        </span>
        <span className="font-semibold">{alert.name}</span>
      </p>
      <p className="text-sm text-fg-muted">
        {alert.itemKind === 'skill' ? 'A skill' : 'An agent'} you liked was
        updated{alert.author ? ` by @${alert.author}` : ''}
      </p>
      <div className="flex flex-wrap gap-2">
        <Link
          to={
            alert.itemKind === 'skill'
              ? `/skills/${alert.id}`
              : `/agents/${alert.id}`
          }
          onClick={onNavigate}
          className={pill}
        >
          View item
        </Link>
        <button type="button" onClick={() => onDismiss(alert)} className={pill}>
          Dismiss
        </button>
      </div>
    </li>
  )
}

export function FollowRequestRow({
  alert,
  person,
  onDone,
}: {
  alert: FollowRequestAlert
  person?: Person
  onDone: (key: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const label =
    person?.name ?? (person?.handle ? `@${person.handle}` : 'Someone')
  async function act(action: 'approve' | 'decline') {
    if (busy) return
    setBusy(true)
    setError(false)
    try {
      const f = await import('@/services/follows')
      if (action === 'approve') await f.approveFollower(alert.uid)
      else await f.removeFollower(alert.uid)
      onDone(alert.key)
    } catch {
      setError(true)
      setBusy(false)
    }
  }
  return (
    <li className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0 max-md:rounded-2xl max-md:border-0 max-md:bg-surface">
      <p className="[overflow-wrap:anywhere]">
        <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
          follow request
        </span>
        <span className="font-semibold">{label}</span>
        {person?.handle && person.name && (
          <span className="text-sm text-fg-muted"> @{person.handle}</span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void act('approve')}
          className={primary}
        >
          Approve
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void act('decline')}
          className={pill}
        >
          Decline
        </button>
        {person?.handle && (
          <Link to={`/u/${person.handle}`} className={pill}>
            View profile
          </Link>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-danger-text">
          That did not work. Try again.
        </p>
      )}
    </li>
  )
}

export function NewFollowersRow({
  alert,
  people,
  onDismiss,
}: {
  alert: NewFollowersAlert
  people: Record<string, Person>
  onDismiss: (alert: NewFollowersAlert) => void
}) {
  const names = alert.uids.map((id) => {
    const person = people[id]
    return person?.name ?? (person?.handle ? `@${person.handle}` : 'Someone')
  })
  const rest = alert.total - names.length
  const list =
    names.length > 1
      ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      : names[0]
  const only = alert.total === 1 ? people[alert.uids[0]] : undefined
  return (
    <li className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0 max-md:rounded-2xl max-md:border-0 max-md:bg-surface">
      <p className="[overflow-wrap:anywhere]">
        <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
          {alert.total === 1 ? 'new follower' : 'new followers'}
        </span>
        <span className="font-semibold">
          {rest > 0 ? `${list} and ${rest} more` : list}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        {only?.handle && (
          <Link to={`/u/${only.handle}`} className={primary}>
            View profile
          </Link>
        )}
        <button type="button" onClick={() => onDismiss(alert)} className={pill}>
          Dismiss
        </button>
      </div>
    </li>
  )
}
