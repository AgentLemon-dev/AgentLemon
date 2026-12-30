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
  parseKey,
  parseSaves,
  removeSaved,
} from '../lib/profileSaves'
import type {
  ProfileSaves,
  SavedKey,
  SavedVisibility,
} from '../lib/profileSaves'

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
  async function listable(key: SavedKey): Promise<boolean> {
    const parsed = parseKey(key)
    if (!parsed) return false
    try {
      const item = (await getDoc(doc(db, `${parsed.kind}s`, parsed.id))).data()
      return item?.visibility === 'public' && item.review_status === 'approved'
    } catch (error) {
      if ((error as { code?: string }).code === 'permission-denied')
        return false
      throw error
    }
  }
  /** Read and write together, so an older tab cannot undo a newer choice. */
  async function change(
    next: (current: ProfileSaves) => ProfileSaves,
  ): Promise<ProfileSaves> {
    return runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref(uid))
      const current = snap.exists() ? parseSaves(snap.data()) : DEFAULT_SAVES
      const result = next(current)
      if (result !== current)
        transaction.set(ref(uid), {
          ...result,
          updated_at: serverTimestamp(),
        })
      return result
    })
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
    /**
     * Adds or removes one item, leaving the rest and who may see them as they
     * are now. Only a public, approved item can be added: the list itself may
     * be public, and must not name anything that is not.
     */
    async set(key: SavedKey, liked: boolean): Promise<ProfileSaves> {
      if (liked && !(await listable(key))) return this.current()
      return change((current) =>
        current.items.includes(key) === liked
          ? current
          : liked
            ? addSaved(current, key)
            : removeSaved(current, key),
      )
    },
    /** Changes who may see the list, never what is on it. */
    async setVisibility(visibility: SavedVisibility): Promise<ProfileSaves> {
      if (!isVisibility(visibility))
        throw new Error('Pick who can see your Liked list.')
      return change((current) =>
        current.visibility === visibility
          ? current
          : { ...current, visibility },
      )
    },
    async current(): Promise<ProfileSaves> {
      const snap = await getDoc(ref(uid))
      return snap.exists() ? parseSaves(snap.data()) : DEFAULT_SAVES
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
