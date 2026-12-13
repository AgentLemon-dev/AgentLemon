import { Check, Copy } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { copyText, COPY_CONFIRMATION_MS } from '@/lib/clipboard'
import {
  findSavedUpdates,
  followRequestAlerts,
  markSeen,
  readSeen,
  savedUpdatePrompt,
  seenStorageKey,
  type BellAlert,
  type FollowRequestAlert,
  type SavedVersionAlert,
  type SeenVersions,
} from '@/lib/bellAlerts'
import { agentRepository } from '@/lib/agentRepository'
import { skillRepository } from '@/lib/skillRepository'
import { Link } from '@/router/Router'

interface Person {
  handle: string | null
  name: string | null
}

const store = () => globalThis.localStorage

function writeSeen(uid: string, seen: SeenVersions) {
  try {
    store()?.setItem(seenStorageKey(uid), JSON.stringify(seen))
  } catch {
    /* private mode: the alert simply shows again next visit */
  }
}

/**
 * Alerts that do not come from stack pins: new versions of Saved items and
 * follow requests. Each source fails on its own, so a failed read never hides
 * the others. `pinned` holds `kind:id` keys the pin alerts already cover.
 */
export function useBellAlerts(uid: string, pinned: ReadonlySet<string> | null) {
  const [alerts, setAlerts] = useState<BellAlert[]>([])
  const [people, setPeople] = useState<Record<string, Person>>({})
  const [seen, setSeen] = useState<SeenVersions>({})

  useEffect(() => {
    if (!pinned) return
    let live = true
    void (async () => {
      const found: BellAlert[] = []
      try {
        const { getProfileSaves } = await import('@/services/profileSaves')
        const saves = await getProfileSaves(uid)
        const keys = (saves?.items ?? []).filter(
          (key) => !key.startsWith('council:'),
        )
        if (keys.length > 0) {
          const [skills, agents] = await Promise.all([
            skillRepository.listSkills(),
            agentRepository.listAgents(),
          ])
          if (skills.state !== 'error') {
            const current = new Map<string, { version: string; name: string }>()
            for (const s of skills.skills)
              current.set(`skill:${s.id}`, { version: s.version, name: s.name })
            for (const a of agents)
              current.set(`agent:${a.id}`, { version: a.version, name: a.name })
            const result = findSavedUpdates(
              keys,
              current,
              readSeen(store()?.getItem(seenStorageKey(uid)) ?? null),
              pinned,
            )
            writeSeen(uid, result.seen)
            if (live) setSeen(result.seen)
            found.push(...result.alerts)
          }
        }
      } catch {
        /* saved items could not be checked; follow requests still show */
      }
      try {
        const f = await import('@/services/follows')
        const page = await f.listFollowers(uid, 'pending', 20)
        const uids = page.items.map((item) => item.follower_uid)
        const { getProfile } = await import('@/services/profiles')
        const profiles = await Promise.all(
          uids.map((id) => getProfile(id).catch(() => null)),
        )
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
        found.push(...followRequestAlerts(uids))
      } catch {
        /* follow requests could not be checked */
      }
      if (live) setAlerts(found)
    })()
    return () => {
      live = false
    }
  }, [uid, pinned])

  const remove = useCallback((key: string) => {
    setAlerts((list) => list.filter((alert) => alert.key !== key))
  }, [])

  const dismissSaved = useCallback(
    (alert: SavedVersionAlert) => {
      const next = markSeen(seen, alert)
      setSeen(next)
      writeSeen(uid, next)
      remove(alert.key)
    },
    [remove, seen, uid],
  )

  return { alerts, people, remove, dismissSaved }
}

const pill =
  'inline-flex h-9 items-center whitespace-nowrap rounded-full bg-surface-2 px-3.5 text-[13px] font-semibold'
const primary =
  'inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-accent px-3.5 text-[13px] font-semibold text-accent-ink'

export function SavedAlertRow({
  alert,
  onDismiss,
  onNavigate,
}: {
  alert: SavedVersionAlert
  onDismiss: (alert: SavedVersionAlert) => void
  onNavigate: () => void
}) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  async function copy() {
    const result = await copyText(savedUpdatePrompt(alert))
    if (result === 'copied') {
      setCopied(true)
      setFailed(false)
      window.setTimeout(() => setCopied(false), COPY_CONFIRMATION_MS)
    } else setFailed(true)
  }
  return (
    <li className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0">
      <p className="[overflow-wrap:anywhere]">
        <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
          saved {alert.itemKind}
        </span>
        <span className="font-semibold">{alert.name}</span>
      </p>
      <p className="font-mono text-[13px] text-fg-muted">
        v{alert.from} → v{alert.to}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void copy()} className={primary}>
          {copied ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Copy className="size-4" aria-hidden="true" />
          )}
          {copied ? 'Copied' : 'Copy prompt'}
        </button>
        <Link
          to={
            alert.itemKind === 'skill'
              ? `/skills/${alert.id}`
              : `/agents?agent=${alert.id}`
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
      {failed && (
        <p role="alert" className="text-xs text-danger-text">
          Could not copy. Try again.
        </p>
      )}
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
    <li className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0">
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
