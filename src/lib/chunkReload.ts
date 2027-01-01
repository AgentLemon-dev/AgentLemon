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
  try {
    const last = Number(storage.getItem(RELOAD_KEY) ?? 0)
    if (now - last < RELOAD_WINDOW_MS) return false
    storage.setItem(RELOAD_KEY, String(now))
  } catch {
    return false
  }
  reload()
  return true
}

/**
 * True when the site itself answers right now. Phones can keep saying they are
 * online for a while after the connection drops (airplane mode on an iPhone,
 * for one), so "online" from the browser is not trusted: this asks the site.
 * Any answer counts, even an error page; only no answer at all is a no.
 */
export async function siteReachable(
  fetcher: typeof fetch = (input, init) => fetch(input, init),
  timeoutMs = 4000,
): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    await fetcher(`/favicon.svg?reachable=${Date.now()}`, {
      method: 'HEAD',
      cache: 'no-store',
      signal: controller.signal,
    })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Reloads for a new version only when the site answers. Returns true when a
 * reload was started; false means show the "This page did not load" card.
 */
export async function reloadForNewVersionIfReachable(
  reachable: () => Promise<boolean> = siteReachable,
  reload: () => boolean = reloadForNewVersion,
): Promise<boolean> {
  if (!(await reachable())) return false
  return reload()
}
