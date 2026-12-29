import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import {
  addSaved,
  DEFAULT_SAVES,
  isVisibility,
  parseSaves,
  removeSaved,
} from '../lib/profileSaves'
import type { ProfileSaves, SavedKey } from '../lib/profileSaves'

/**
 * SDK-backed store for `liked/{uid}`, the items a person gave a thumbs up
 * (README section 4, 2026-12-29). The public facade imports it only when
 * needed.
 */
export function createProfileSavesStore(db: Firestore, uid: string) {
  const ref = (owner: string) => {
    if (!owner || owner.includes('/')) throw new Error('Invalid user id')
    return doc(db, 'liked', owner)
  }
  return {
    /**
     * A person's Liked list, or null when the viewer is not allowed to read
     * them (the owner chose friends or private). A missing document reads as
     * the private default for the owner and as null for everyone else.
     */
    async get(owner: string): Promise<ProfileSaves | null> {
      try {
        const snap = await getDoc(ref(owner))
        if (snap.exists()) return parseSaves(snap.data())
        return owner === uid ? DEFAULT_SAVES : null
      } catch (error) {
        if ((error as { code?: string }).code === 'permission-denied')
          return null
        throw error
      }
    },
    /** Adds or removes one item. Writes nothing when already so. */
    async set(key: SavedKey, liked: boolean): Promise<void> {
      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(ref(uid))
        const current = snap.exists() ? parseSaves(snap.data()) : DEFAULT_SAVES
        if (current.items.includes(key) === liked) return
        const next = liked ? addSaved(current, key) : removeSaved(current, key)
        transaction.set(ref(uid), { ...next, updated_at: serverTimestamp() })
      })
    },
    async save(input: ProfileSaves): Promise<ProfileSaves> {
      if (!isVisibility(input.visibility))
        throw new Error('Pick who can see your Liked list.')
      const next = parseSaves(input as unknown as Record<string, unknown>)
      await setDoc(ref(uid), { ...next, updated_at: serverTimestamp() })
      return next
    },
  }
}
