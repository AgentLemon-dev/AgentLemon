import {
  DEFAULT_THEME,
  LEGACY_MODE_KEY,
  THEME_KEY,
  isThemeId,
  resolveSavedTheme,
  type ThemeId,
} from './themes'

/** The slice of `Storage` this module needs, so tests can pass a fake. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** The browser's localStorage, or null when even touching it throws. */
export function browserStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function get(storage: StorageLike | null, key: string): string | null {
  try {
    return storage ? storage.getItem(key) : null
  } catch {
    return null
  }
}

/**
 * The saved theme. Anyone who never picked one but had chosen Mode gets the
 * matching theme (dark to T5, light to T1). Everyone else gets the default.
 */
export function loadTheme(storage: StorageLike | null): ThemeId {
  return resolveSavedTheme(
    get(storage, THEME_KEY),
    get(storage, LEGACY_MODE_KEY),
  )
}

export function saveTheme(storage: StorageLike | null, id: ThemeId): void {
  if (!isThemeId(id)) return
  try {
    storage?.setItem(THEME_KEY, id)
  } catch {
    // Blocked or full storage: the choice just will not persist.
  }
}

/** The old appearance keys. Cleared once a theme is chosen. */
const OLD_KEYS = [
  'agentlemon.appearance.bg.dark',
  'agentlemon.appearance.bg.light',
  'agentlemon.appearance.customBg.dark',
  'agentlemon.appearance.customBg.light',
  'agentlemon.appearance.accent',
  'agentlemon.appearance.customAccent',
  'agentlemon.appearance.cache',
  'agentlemon.appearance.mapCache',
  LEGACY_MODE_KEY,
]

/** Removes the keys the retired Mode, background and accent pickers wrote. */
export function clearOldAppearance(storage: StorageLike | null): void {
  for (const key of OLD_KEYS) {
    try {
      storage?.removeItem(key)
    } catch {
      // Ignore.
    }
  }
}

export { DEFAULT_THEME }
