/**
 * Bell notices for items removed as harmful that a person liked, saved a copy
 * of, or pinned on an AI. Nothing is stored in the database: what was dismissed
 * lives in this browser, like review notices.
 */

export interface PulledNotice {
  /** `kind:id` of the removed item. */
  key: string
  kind: 'agent' | 'skill' | 'council'
  id: string
  name: string
  /** A saved copy is locked, which matters more than a like or a pin. */
  how: 'copy' | 'liked' | 'pinned'
}

export interface RestoredPulledNotice {
  key: string
  kind: PulledNotice['kind']
  id: string
  name: string
  how: 'copy' | 'use'
  at: string
}

export interface PulledHistoryEntry {
  kind: PulledNotice['kind']
  id: string
  name: string
  how: PulledNotice['how']
  state: 'removed' | 'restored'
  restoredHow?: RestoredPulledNotice['how']
  at?: string
  dismissed?: boolean
}

export type PulledHistory = Record<string, PulledHistoryEntry>

export interface Held {
  liked: readonly string[]
  pinned: ReadonlySet<string>
  /** Originals of the person's saved copies, with the name kept at save time. */
  copies: readonly { source: string; name: string }[]
  /** Listed items that are public again. Only a locked copy still matters. */
  back?: ReadonlySet<string>
}

export function findPulledNotices(
  pulled: ReadonlySet<string>,
  held: Held,
  names: ReadonlyMap<string, string>,
  dismissed: ReadonlySet<string>,
): PulledNotice[] {
  const liked = new Set(held.liked)
  const notices: PulledNotice[] = []
  for (const key of pulled) {
    if (dismissed.has(key)) continue
    const match = /^(agent|skill|council):(.+)$/.exec(key)
    if (!match) continue
    const copy = held.copies.find((entry) => entry.source === key)
    const how = copy
      ? 'copy'
      : held.back?.has(key)
        ? null
        : liked.has(key)
          ? 'liked'
          : held.pinned.has(key)
            ? 'pinned'
            : null
    if (!how) continue
    notices.push({
      key,
      kind: match[1] as PulledNotice['kind'],
      id: match[2],
      name: copy?.name ?? names.get(key) ?? match[2],
      how,
    })
  }
  return notices
}

export const PULLED_NOTICE_TEXT: Record<PulledNotice['how'], string> = {
  copy: 'The original was removed as harmful. Your saved copy is locked: you can delete it.',
  liked: 'You liked this. It was removed as harmful.',
  pinned: 'This is on one of your AIs. It was removed as harmful.',
}

export const PULLED_ADVICE =
  'If you installed it on your computer, delete it there too.'

const storageKey = (uid: string) => `agentlemon.bell.pulled.${uid}`
const historyStorageKey = (uid: string) =>
  `agentlemon.bell.pulled-history.${uid}`

function isPulledKind(value: unknown): value is PulledNotice['kind'] {
  return value === 'agent' || value === 'skill' || value === 'council'
}

function isPulledHow(value: unknown): value is PulledNotice['how'] {
  return value === 'copy' || value === 'liked' || value === 'pinned'
}

function isHistoryEntry(
  key: string,
  value: unknown,
): value is PulledHistoryEntry {
  if (!/^(agent|skill|council):.+$/.test(key)) return false
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Partial<PulledHistoryEntry>
  return (
    isPulledKind(entry.kind) &&
    entry.id === key.slice(key.indexOf(':') + 1) &&
    typeof entry.name === 'string' &&
    isPulledHow(entry.how) &&
    (entry.state === 'removed' || entry.state === 'restored') &&
    (entry.state === 'removed'
      ? entry.restoredHow === undefined
      : entry.restoredHow === 'copy' || entry.restoredHow === 'use') &&
    (entry.at === undefined || typeof entry.at === 'string') &&
    (entry.dismissed === undefined || typeof entry.dismissed === 'boolean')
  )
}

/** Removal history stays per account so a later restore can reach only warned browsers. */
export function loadPulledHistory(uid: string): PulledHistory {
  try {
    const raw: unknown = JSON.parse(
      window.localStorage.getItem(historyStorageKey(uid)) ?? '{}',
    )
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
    return Object.fromEntries(
      Object.entries(raw).filter(([key, value]) => isHistoryEntry(key, value)),
    )
  } catch {
    return {}
  }
}

export function savePulledHistory(
  uid: string,
  history: PulledHistory,
): boolean {
  try {
    window.localStorage.setItem(historyStorageKey(uid), JSON.stringify(history))
    return true
  } catch {
    // Without browser storage a restore cannot be tied to a warning.
    return false
  }
}

/** Only a successfully read removed list can advance a removal to a restore. */
export function reconcilePulledHistory(
  history: PulledHistory,
  pulled: ReadonlySet<string>,
  warnings: readonly PulledNotice[],
  restorations: ReadonlyMap<string, RestoredPulledNotice['how'] | null>,
  at: string,
  readSucceeded = true,
): PulledHistory {
  if (!readSucceeded) return history
  const next = { ...history }
  for (const key of pulled) {
    if (next[key]?.state === 'restored') delete next[key]
  }
  for (const notice of warnings) {
    // The catalog drops a removed item, leaving only its id to show. Keep the
    // name seen earlier.
    const known = next[notice.key]?.name
    next[notice.key] = {
      kind: notice.kind,
      id: notice.id,
      name: notice.name === notice.id && known ? known : notice.name,
      how: notice.how,
      state: 'removed',
    }
  }
  for (const [key, entry] of Object.entries(next)) {
    if (entry.state !== 'removed' || pulled.has(key)) continue
    if (!restorations.has(key)) continue
    const restoredHow = restorations.get(key)
    if (!restoredHow) {
      delete next[key]
      continue
    }
    next[key] = { ...entry, state: 'restored', restoredHow, at }
  }
  return next
}

export function listRestoredPulled(
  history: PulledHistory,
): RestoredPulledNotice[] {
  return Object.entries(history).flatMap(([key, entry]) =>
    entry.state === 'restored' && entry.restoredHow && !entry.dismissed
      ? [
          {
            key,
            kind: entry.kind,
            id: entry.id,
            name: entry.name,
            how: entry.restoredHow,
            at: entry.at ?? '',
          },
        ]
      : [],
  )
}

export function dismissRestoredPulled(uid: string, key: string) {
  const history = loadPulledHistory(uid)
  const entry = history[key]
  if (entry?.state !== 'restored') return
  savePulledHistory(uid, {
    ...history,
    [key]: { ...entry, dismissed: true },
  })
}

/**
 * Dismissals of items still listed. The others are forgotten here, so an item
 * taken down again alerts again, if a page was opened in between.
 */
export function loadDismissedPulled(
  uid: string,
  pulled: ReadonlySet<string>,
): Set<string> {
  try {
    const list: unknown = JSON.parse(
      window.localStorage.getItem(storageKey(uid)) ?? '[]',
    )
    if (!Array.isArray(list)) return new Set()
    const kept = new Set(
      list.filter((key): key is string => pulled.has(key as string)),
    )
    if (kept.size !== list.length) saveDismissedPulled(uid, kept)
    return kept
  } catch {
    return new Set()
  }
}

export function saveDismissedPulled(uid: string, keys: ReadonlySet<string>) {
  try {
    window.localStorage.setItem(storageKey(uid), JSON.stringify([...keys]))
  } catch {
    // Private mode: the notice comes back on the next visit.
  }
}
