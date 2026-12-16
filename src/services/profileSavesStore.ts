import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { DEFAULT_SAVES, isVisibility, parseSaves } from '../lib/profileSaves'
import type { ProfileSaves } from '../lib/profileSaves'

/** SDK-backed store; the public facade imports it only when needed. */
export function createProfileSavesStore(db: Firestore, uid: string) {
  const ref = (owner: string) => {
    if (!owner || owner.includes('/')) throw new Error('Invalid user id')
    return doc(db, 'profile_saves', owner)
  }
  return {
    /**
     * A person's bookmarks, or null when the viewer is not allowed to read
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
    async save(input: ProfileSaves): Promise<ProfileSaves> {
      if (!isVisibility(input.visibility))
        throw new Error('Pick who can see your Bookmarks tab.')
      const next = parseSaves(input as unknown as Record<string, unknown>)
      await setDoc(ref(uid), { ...next, updated_at: serverTimestamp() })
      return next
    },
  }
}
