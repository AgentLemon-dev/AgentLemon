/**
 * Alerts for the update bell that do not come from stack pins.
 *
 * Each source (saved items, follow requests, and later review results and
 * direct messages) turns its own data into `BellAlert` values. The bell only
 * renders alerts, so a new source adds one function here and one loader in the
 * bell, nothing else.
 *
 * Saved items store no version, so the version a person last saw lives in this
 * browser (`localStorage`), never in a stored record. The first check on a
 * device records the current versions without alerting. The trade-off: an
 * alert shows once per browser, not once per account.
 */
import { compareVersions } from './semver'

export interface SavedVersionAlert {
  kind: 'saved-version'
  /** ISO 8601: the catalog's update time, else when the bell first showed it. */
  at: string
  key: string
  itemKind: 'agent' | 'skill'
  id: string
  name: string
  from: string
  to: string
}

export interface FollowRequestAlert {
  kind: 'follow-request'
  /** ISO 8601: when the request was made. */
  at: string
  key: string
  uid: string
}

/** People who followed a public account since the last time this was cleared. */
export interface NewFollowersAlert {
  kind: 'new-followers'
  /** ISO 8601: when the newest of them followed. Clearing moves the mark here. */
  at: string
  key: 'new-followers'
  uids: string[]
  total: number
}

export type BellAlert =
  SavedVersionAlert | FollowRequestAlert | NewFollowersAlert

/** Entry in `first_seen`: followers up to this time are already seen. */
export const FOLLOWERS_SEEN_KEY = 'followers-seen'

/**
 * `followers` are the newest first, with the time each one followed (the
 * follow record's own `created_at`). With no mark yet, today's followers are
 * taken as seen so an old account does not open with a pile of alerts.
 */
export function findNewFollowers(
  followers: readonly { uid: string; at: string }[],
  mark: string | undefined,
): { alert: NewFollowersAlert | null; mark: string | undefined } {
  if (followers.length === 0) return { alert: null, mark }
  if (!mark) return { alert: null, mark: followers[0].at }
  const fresh = followers.filter((f) => f.at > mark)
  if (fresh.length === 0) return { alert: null, mark }
  return {
    alert: {
      kind: 'new-followers',
      key: 'new-followers',
      at: fresh[0].at,
      uids: fresh.slice(0, 3).map((f) => f.uid),
      total: fresh.length,
    },
    mark,
  }
}

/** Versions this browser has seen for saved items, by `agent:id` / `skill:id`. */
export type SeenVersions = Record<string, string>

export interface PublicItem {
  version: string
  name: string
  /** ISO 8601 from the public catalog files, when they carry it. */
  updated?: string
}

/**
 * Saved items whose public version is newer than the one this browser last
 * saw. `seen` is updated for items met for the first time; the caller stores
 * the returned `seen`. Items already pinned in a stack are left to the pin
 * alert so nobody sees the same release twice.
 */
export function findSavedUpdates(
  saved: readonly string[],
  current: ReadonlyMap<string, PublicItem>,
  seen: SeenVersions,
  pinned: ReadonlySet<string> = new Set(),
): { alerts: SavedVersionAlert[]; seen: SeenVersions } {
  const next: SeenVersions = {}
  const alerts: SavedVersionAlert[] = []
  for (const key of saved) {
    const match = /^(agent|skill):(.+)$/.exec(key)
    const item = current.get(key)
    if (!match || !item) continue
    const before = seen[key]
    next[key] = before ?? item.version
    if (!before || pinned.has(key)) {
      if (pinned.has(key)) next[key] = item.version
      continue
    }
    if (compareVersions(item.version, before) > 0)
      alerts.push({
        kind: 'saved-version',
        at: item.updated ?? '',
        key,
        itemKind: match[1] as 'agent' | 'skill',
        id: match[2],
        name: item.name,
        from: before,
        to: item.version,
      })
  }
  // An alert keeps the old version in `seen` until the person dismisses it.
  return { alerts, seen: next }
}

/** Mark one alert as read: this browser now treats `to` as seen. */
export function markSeen(seen: SeenVersions, alert: SavedVersionAlert) {
  return { ...seen, [alert.key]: alert.to }
}

export function followRequestAlerts(
  requests: readonly { uid: string; at: string }[],
) {
  return requests.map(({ uid, at }): FollowRequestAlert => ({
    kind: 'follow-request',
    at,
    key: `follow:${uid}`,
    uid,
  }))
}

/**
 * `users/{uid}/private/bell_seen`, owner-only. `saved` holds the version of
 * each Saved item the person has seen; `first_seen` holds when the bell first
 * showed an alert (`<alert key>@<version>`), which is what sorts the bell.
 */
export const BELL_SEEN_SCHEMA_VERSION = 1
export const MAX_SAVED_SEEN = 100
export const MAX_FIRST_SEEN = 300

export interface BellSeenDoc {
  bell_seen_schema_version: typeof BELL_SEEN_SCHEMA_VERSION
  saved: SeenVersions
  first_seen: Record<string, string>
  /** ISO 8601. */
  updated_at: string
}

export function emptyBellSeen(now: Date): BellSeenDoc {
  return {
    bell_seen_schema_version: BELL_SEEN_SCHEMA_VERSION,
    saved: {},
    first_seen: {},
    updated_at: now.toISOString(),
  }
}

function textMap(value: unknown, max: number, valueMax: number) {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return null
  const entries = Object.entries(value)
  if (entries.length > max) return null
  const out: Record<string, string> = {}
  for (const [key, entry] of entries) {
    if (
      key.length < 1 ||
      key.length > 1500 ||
      typeof entry !== 'string' ||
      entry.length < 1 ||
      entry.length > valueMax
    )
      return null
    out[key] = entry
  }
  return out
}

/** Strict reader. Anything odd reads as null, and the bell starts over. */
export function readBellSeen(value: unknown): BellSeenDoc | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  const saved = textMap(raw.saved, MAX_SAVED_SEEN, 40)
  const first = textMap(raw.first_seen, MAX_FIRST_SEEN, 40)
  if (
    Object.keys(raw).length !== 4 ||
    raw.bell_seen_schema_version !== BELL_SEEN_SCHEMA_VERSION ||
    !saved ||
    !first ||
    typeof raw.updated_at !== 'string' ||
    raw.updated_at.length === 0 ||
    raw.updated_at.length > 40
  )
    return null
  return {
    bell_seen_schema_version: BELL_SEEN_SCHEMA_VERSION,
    saved,
    first_seen: first,
    updated_at: raw.updated_at,
  }
}

/**
 * Record when each current alert id (`<key>@<version>`) was first shown and
 * drop entries for alerts that are gone. Returns the time of every id given.
 */
export function stampFirstSeen(
  first: Record<string, string>,
  ids: readonly string[],
  now: Date,
): { first: Record<string, string>; at: Record<string, string> } {
  const next: Record<string, string> = {}
  for (const id of ids.slice(0, MAX_FIRST_SEEN))
    next[id] = first[id] ?? now.toISOString()
  return { first: next, at: next }
}

/** Newest first. Alerts with the same time keep their order. */
export function newestFirst<T extends { at: string }>(items: readonly T[]) {
  return [...items].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
}

/** The prompt for a saved item with a new version. */
export function savedUpdatePrompt(alert: SavedVersionAlert): string {
  return `Using the AgentLemon connector, compare the ${alert.itemKind} "${alert.name}" (id ${alert.id}) version ${alert.from} with version ${alert.to}. Load both versions, then tell me in plain words what changed and whether it affects the results I get. Do not change anything in my account.`
}
