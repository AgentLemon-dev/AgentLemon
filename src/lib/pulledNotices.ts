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
