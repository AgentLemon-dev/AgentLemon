import { hasBlockedWord, type RatingComment } from './blockedWords'

/** Newest comments read live. Older ones come from the hourly static file. */
export const LIVE_COMMENTS_SHOWN = 20
/** Comments kept on screen in all, as in the static file. */
export const COMMENTS_ON_SCREEN = 50

export interface LiveCommentDoc {
  id: string
  data: Record<string, unknown>
}

/**
 * Turns the newest comment documents (newest first, as the query returns
 * them) into what the page shows: oldest first, deleted and blocked-word
 * comments dropped, the same rules the hourly export applies.
 */
export function commentsFromDocs(docs: LiveCommentDoc[]): RatingComment[] {
  const live: RatingComment[] = []
  for (const { id, data } of docs) {
    if (data.deleted !== false) continue
    const body = typeof data.body === 'string' ? data.body : ''
    if (!body || hasBlockedWord(body)) continue
    live.push({
      id,
      author_handle:
        typeof data.author_handle === 'string' ? data.author_handle : '',
      ...(typeof data.author_uid === 'string' && {
        author_uid: data.author_uid,
      }),
      body,
      created_at:
        typeof data.created_at === 'string'
          ? data.created_at
          : new Date().toISOString(),
    })
    if (live.length >= LIVE_COMMENTS_SHOWN) break
  }
  return live.reverse()
}

/** A vote count from a stored stats map; anything but a whole number >= 0 is unknown. */
export function countOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null
}

const deleted = new Set<string>()

/** Remembers a comment deleted in this tab so the static file cannot bring it back. */
export function forgetComment(id: string): void {
  deleted.add(id)
}

/**
 * The page's comment list: the live newest ones, plus the older ones from the
 * static file when the live read hit its limit. Null until the live read arrives.
 */
export function mergeComments(
  staticList: readonly RatingComment[] | undefined,
  live: readonly RatingComment[] | null,
  hitLimit: boolean,
): RatingComment[] | null {
  if (!live) return null
  if (!hitLimit || !staticList?.length) return [...live]
  const ids = new Set(live.map((c) => c.id))
  const oldest = live[0]?.created_at ?? ''
  const older = staticList.filter(
    (c) => !ids.has(c.id) && !deleted.has(c.id) && c.created_at < oldest,
  )
  return [...older, ...live].slice(-COMMENTS_ON_SCREEN)
}
