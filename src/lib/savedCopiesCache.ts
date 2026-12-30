/**
 * The signed-in person's saved copies, read once for a screenful of buttons
 * and cards. The Firestore code loads only when somebody signed in asks, and
 * the store clears this whenever the record changes, so a page opened right
 * after a save or a delete never shows the old answer.
 */
import { lockedCopies } from './pulled'
import type { SavedCopy } from './savedCopies'

export interface Saved {
  copies: Record<string, SavedCopy>
  locked: ReadonlySet<string>
}

export const NONE_SAVED: Saved = { copies: {}, locked: new Set() }
const FRESH_MS = 15_000
let cache: { uid: string; at: number; value: Promise<Saved> } | null = null

export function clearSavedCache() {
  cache = null
}

async function load(): Promise<Saved> {
  const { savedCopiesStore } = await import('../services/savedCopiesStore')
  const store = await savedCopiesStore()
  const doc = await store.load()
  if (Object.keys(doc.copies).length === 0) return NONE_SAVED
  return { copies: doc.copies, locked: lockedCopies(doc, await store.pulled()) }
}

export function recentSaved(uid: string): Promise<Saved> {
  if (cache && cache.uid === uid && Date.now() - cache.at <= FRESH_MS)
    return cache.value
  const mine = { uid, at: Date.now(), value: load() }
  cache = mine
  mine.value.catch(() => {
    if (cache === mine) cache = null
  })
  return mine.value
}
