import { useSyncExternalStore } from 'react'

/**
 * The visitor's answer to "can we use Google Analytics?". It lives only in
 * this browser. Everything about Analytics follows it: no answer means off.
 */
export type CookieChoice = 'allow' | 'deny'

export const COOKIE_CHOICE_KEY = 'agentlemon.cookieChoice'
/** Raise only when what we ask for changes: everyone is then asked again. */
export const COOKIE_CHOICE_VERSION = 1

/** Holds the answer for this page load when browser storage is blocked. */
let unsaved: CookieChoice | null = null
const listeners = new Set<() => void>()

/** Reading `localStorage` itself can throw when storage is blocked. */
function browserStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

/** Without storage we could not remember a "no", so nobody is asked. */
export function canRemember(storage = browserStorage()): boolean {
  try {
    if (!storage) return false
    const probe = `${COOKIE_CHOICE_KEY}.probe`
    storage.setItem(probe, '1')
    storage.removeItem(probe)
    return true
  } catch {
    return false
  }
}

export function readCookieChoice(
  storage = browserStorage(),
): CookieChoice | null {
  try {
    const saved: unknown = JSON.parse(
      storage?.getItem(COOKIE_CHOICE_KEY) ?? 'null',
    )
    if (saved && typeof saved === 'object') {
      const { v, choice } = saved as { v?: unknown; choice?: unknown }
      if (
        v === COOKIE_CHOICE_VERSION &&
        (choice === 'allow' || choice === 'deny')
      )
        return choice
    }
  } catch {
    /* Blocked storage or a damaged value counts as no answer. */
  }
  return unsaved
}

export function saveCookieChoice(
  choice: CookieChoice,
  storage = browserStorage(),
): void {
  unsaved = null
  try {
    if (!storage) throw new Error('No storage')
    storage.setItem(
      COOKIE_CHOICE_KEY,
      JSON.stringify({
        v: COOKIE_CHOICE_VERSION,
        choice,
        at: new Date().toISOString(),
      }),
    )
  } catch {
    unsaved = choice
    // An older saved "allow" must not outlive a "no" that could not be saved.
    try {
      storage?.removeItem(COOKIE_CHOICE_KEY)
    } catch {
      /* Nothing more to do: `unsaved` holds for this page load. */
    }
  }
  for (const listener of listeners) listener()
}

/** Calls back when the answer changes here or in another tab. */
export function subscribeCookieChoice(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    // `null` means the whole storage was cleared.
    if (event.key === COOKIE_CHOICE_KEY || event.key === null) listener()
  }
  listeners.add(listener)
  window.addEventListener('storage', onStorage)
  // A page brought back by the Back button missed what other tabs did.
  window.addEventListener('pageshow', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('pageshow', listener)
  }
}

export function useCookieChoice(): CookieChoice | null {
  return useSyncExternalStore(subscribeCookieChoice, () => readCookieChoice())
}
