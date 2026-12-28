import { hasBlockedWord, type RatingComment } from './blockedWords'

/** Newest comments kept on screen. The rules cap a list query at 50. */
export const LIVE_COMMENTS_SHOWN = 50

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
