/**
 * Every page but the home page is a separate file with a hashed name, and
 * each deploy replaces those files. A tab opened before a deploy still asks
 * for the old names, which no longer exist, so the import fails. Reloading
 * fetches the new index.html, which names the new files.
 */

const RELOAD_KEY = 'agentlemon:chunk-reload-at'
/** A second failure this soon after a reload is not a stale tab: stop. */
const RELOAD_WINDOW_MS = 10_000

// Chrome, Firefox and Safari word this differently. Vite adds the CSS one.
const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|is not a valid JavaScript MIME type|ChunkLoadError/i

export function isChunkLoadError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const { name, message } = error as { name?: unknown; message?: unknown }
  return (
    name === 'ChunkLoadError' ||
    (typeof message === 'string' && CHUNK_ERROR.test(message))
  )
}

export interface ReloadStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function sessionStore(): ReloadStorage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/**
 * Reloads the page once to pick up the new deploy. Returns false, and does
 * nothing, when a reload already happened in the last few seconds, so a file
 * that is truly missing cannot cause a reload loop.
 */
export function reloadForNewVersion(
  storage: ReloadStorage | null = sessionStore(),
  now = Date.now(),
  reload: () => void = () => window.location.reload(),
): boolean {
  if (!storage) return false
  // Offline, a reload would only land on the offline page and drop what the
  // person was doing. The "This page did not load" card has a Reload button.
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    return false
  const last = Number(storage.getItem(RELOAD_KEY) ?? 0)
  if (now - last < RELOAD_WINDOW_MS) return false
  try {
    storage.setItem(RELOAD_KEY, String(now))
  } catch {
    return false
  }
  reload()
  return true
}
