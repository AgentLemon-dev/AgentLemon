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
  key: string
  itemKind: 'agent' | 'skill'
  id: string
  name: string
  from: string
  to: string
}

export interface FollowRequestAlert {
  kind: 'follow-request'
  key: string
  uid: string
}

export type BellAlert = SavedVersionAlert | FollowRequestAlert

/** Versions this browser has seen for saved items, by `agent:id` / `skill:id`. */
export type SeenVersions = Record<string, string>

export interface PublicItem {
  version: string
  name: string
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

export function followRequestAlerts(uids: readonly string[]) {
  return uids.map((uid): FollowRequestAlert => ({
    kind: 'follow-request',
    key: `follow:${uid}`,
    uid,
  }))
}

export function readSeen(raw: string | null): SeenVersions {
  if (!raw) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      return {}
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    )
  } catch {
    return {}
  }
}

export const seenStorageKey = (uid: string) => `agentlemon.bell.saved.${uid}`

/** The prompt for a saved item with a new version. */
export function savedUpdatePrompt(alert: SavedVersionAlert): string {
  return `Using the AgentLemon connector, compare the ${alert.itemKind} "${alert.name}" (id ${alert.id}) version ${alert.from} with version ${alert.to}. Load both versions, then tell me in plain words what changed and whether it affects the results I get. Do not change anything in my account.`
}
