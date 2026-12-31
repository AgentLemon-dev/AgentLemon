/**
 * Undoing a harmful takedown (README section 4, 2026-12-31). Only the text that
 * was removed, unchanged, can be restored. It is compared with the approved
 * version snapshot, which nobody can rewrite.
 */
export type RemovedState =
  /** Unchanged and still down: it can go back up and copies unlock. */
  | 'restore'
  /** Unchanged, but already live or not public: only the copies unlock. */
  | 'unlock'
  /** The reviewer's own item. */
  | 'own'
  /** The text differs from what was removed. */
  | 'changed'
  /** The author set it so reviewers cannot read it. */
  | 'hidden'
  | 'deleted'
  /** No saved copy of the removed text to compare with. */
  | 'unknown'

type Data = Record<string, unknown>

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (!value || typeof value !== 'object') return JSON.stringify(value) ?? ''
  return `{${Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
    .join(',')}}`
}

/** Everything about an item that is not its text or files. */
const NOT_TEXT = [
  'stats',
  'review_status',
  'visibility',
  'shared_with',
  'author',
]

export function sameText(a: Data, b: Data, alsoIgnore: string[] = []) {
  const skip = new Set([...NOT_TEXT, ...alsoIgnore])
  const text = (data: Data) =>
    stable(
      Object.fromEntries(Object.entries(data).filter(([k]) => !skip.has(k))),
    )
  return text(a) === text(b)
}

/** The author may differ only in the verified mark, as the rules require. */
function sameAuthor(a: Data, b: Data) {
  const who = (data: Data) =>
    stable({ ...(data.author as Data | undefined), verified: undefined })
  return who(a) === who(b)
}

export function removedState({
  item,
  snapshot,
  noted,
  reviewer,
  hidden = false,
}: {
  item: Data | null
  snapshot: Data | null
  /** The version recorded at the takedown. Older takedowns have none. */
  noted: string | null
  reviewer: string
  hidden?: boolean
}): RemovedState {
  if (hidden) return 'hidden'
  if (!item) return 'deleted'
  // With no record, only an item nobody has touched is known to be the text
  // that was removed: any edit by its author sets it back to pending.
  if (!noted && item.review_status !== 'rejected') return 'unknown'
  if (!snapshot) return 'unknown'
  if (
    item.owner_uid !== snapshot.owner_uid ||
    item.version !== snapshot.version ||
    !sameText(item, snapshot) ||
    !sameAuthor(item, snapshot)
  )
    return 'changed'
  if (item.owner_uid === reviewer) return 'own'
  return item.visibility === 'public' && item.review_status !== 'approved'
    ? 'restore'
    : 'unlock'
}
