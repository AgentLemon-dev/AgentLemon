/**
 * Bell notices for the user's own items after a safety review (README
 * section 4, 2026-12-13). Nothing is stored on the item: what the user has
 * already seen lives in this browser, and only reviews from the last 14 days
 * show, so a first visit does not list old history.
 */
export interface ReviewedItem {
  kind: 'skill' | 'agent'
  id: string
  name: string
  version: string
  visibility: string
  review_status: 'pending' | 'approved' | 'rejected'
  /**
   * ISO 8601, when the author last saved it. A review changes only
   * review_status, so this is the nearest date the record holds.
   */
  updated_at: string
  /**
   * The review verdict of the current text, read from the author's own
   * record: Verified, Unverified, or none yet (Pending verification).
   */
  verdict?: 'verified' | 'unverified' | null
}

export interface ReviewNotice {
  /** Changes whenever the outcome or the version does, so a new review shows again. */
  key: string
  kind: 'skill' | 'agent'
  id: string
  name: string
  version: string
  /**
   * published: live, still Pending verification. verified / unverified: the
   * review finished. rejected: taken down (a real key or something harmful).
   */
  outcome: 'published' | 'verified' | 'unverified' | 'rejected'
  /** ISO 8601: the item's last save, the nearest date the record holds. */
  at: string
}

export const REVIEW_NOTICE_DAYS = 14
const DAY = 86_400_000

export function findReviewNotices(
  items: readonly ReviewedItem[],
  dismissed: ReadonlySet<string>,
  now: Date,
): ReviewNotice[] {
  const notices: ReviewNotice[] = []
  for (const item of items) {
    if (item.visibility === 'private') continue
    if (item.review_status === 'pending') continue
    const changed = Date.parse(item.updated_at)
    if (!Number.isFinite(changed)) continue
    if (now.getTime() - changed > REVIEW_NOTICE_DAYS * DAY) continue
    const outcome: ReviewNotice['outcome'] =
      item.review_status === 'rejected'
        ? 'rejected'
        : (item.verdict ?? 'published')
    const key = `${item.kind}:${item.id}@${item.version}:${outcome}`
    if (dismissed.has(key)) continue
    notices.push({
      key,
      kind: item.kind,
      id: item.id,
      name: item.name,
      version: item.version,
      outcome,
      at: item.updated_at,
    })
  }
  return notices
}

const storageKey = (uid: string) => `agentlemon.bell.reviews.${uid}`

export function loadDismissed(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(storageKey(uid))
    const list: unknown = raw ? JSON.parse(raw) : []
    return new Set(
      Array.isArray(list)
        ? list.filter((value): value is string => typeof value === 'string')
        : [],
    )
  } catch {
    return new Set()
  }
}

export function saveDismissed(uid: string, keys: ReadonlySet<string>) {
  try {
    window.localStorage.setItem(
      storageKey(uid),
      JSON.stringify([...keys].slice(-200)),
    )
  } catch {
    // Private mode: the notice comes back on the next visit.
  }
}
