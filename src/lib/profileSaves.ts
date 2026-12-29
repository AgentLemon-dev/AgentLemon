/**
 * The Liked list: public items a person gave a thumbs up, shown on their
 * profile (README section 4, 2026-12-29; it replaced Bookmarks). Stored in
 * `liked/{uid}` as pointers, `agent:<id>` or `skill:<id>`, so it always shows
 * the author's current version and never exposes anything private.
 */
export type SavedKind = 'agent' | 'skill' | 'council'
export type SavedVisibility = 'public' | 'friends' | 'private'
export type SavedKey = `${SavedKind}:${string}`

export interface ProfileSaves {
  /** Newest first. */
  items: SavedKey[]
  visibility: SavedVisibility
}

export const SAVED_MAX = 100
export const SAVED_KEY_MAX = 200

export const DEFAULT_SAVES: ProfileSaves = { items: [], visibility: 'private' }

export const VISIBILITY_LABELS: Record<SavedVisibility, string> = {
  public: 'Everyone',
  friends: 'Friends only',
  private: 'Only me',
}

export function savedKey(kind: SavedKind, id: string): SavedKey {
  return `${kind}:${id}`
}

export function parseKey(key: string): { kind: SavedKind; id: string } | null {
  const match = /^(agent|skill|council):(.+)$/.exec(key)
  return match && key.length <= SAVED_KEY_MAX
    ? { kind: match[1] as SavedKind, id: match[2] }
    : null
}

export function isVisibility(value: unknown): value is SavedVisibility {
  return value === 'public' || value === 'friends' || value === 'private'
}

/** Anything odd in a stored document reads as the safe default. */
export function parseSaves(
  data: Record<string, unknown> | undefined,
): ProfileSaves {
  if (!data) return DEFAULT_SAVES
  const items = Array.isArray(data.items)
    ? [
        ...new Set(
          data.items.filter(
            (item): item is SavedKey =>
              typeof item === 'string' && parseKey(item) !== null,
          ),
        ),
      ].slice(0, SAVED_MAX)
    : []
  return {
    items,
    visibility: isVisibility(data.visibility) ? data.visibility : 'private',
  }
}

/** Adds to the front. Throws a message fit to show when the list is full. */
export function addSaved(saves: ProfileSaves, key: SavedKey): ProfileSaves {
  if (!parseKey(key)) throw new Error('That item cannot be saved to a profile.')
  if (saves.items.includes(key)) return saves
  if (saves.items.length >= SAVED_MAX)
    throw new Error(
      `Your Liked list holds ${SAVED_MAX} items. Remove one to add another.`,
    )
  return { ...saves, items: [key, ...saves.items] }
}

export function removeSaved(saves: ProfileSaves, key: SavedKey): ProfileSaves {
  return { ...saves, items: saves.items.filter((item) => item !== key) }
}
