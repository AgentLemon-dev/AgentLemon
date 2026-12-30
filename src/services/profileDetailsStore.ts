import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { checkDetails, parseDetails } from '../lib/profileDetails'
import type { ProfileDetails } from '../lib/profileDetails'

const millis = (value: unknown) =>
  (value as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0

/**
 * SDK-backed store; the public facade imports it only when a profile opens.
 * Bio and links live in `profile_about`, banner and photo in `profile_details`,
 * so a private account can hide the first two and keep its picture visible.
 */
export function createProfileDetailsStore(db: Firestore, uid: string) {
  const ref = (collection: string, owner: string) => {
    if (!owner || owner.includes('/')) throw new Error('Invalid user id')
    return doc(db, collection, owner)
  }
  /** Null when there is nothing there, 'hidden' when this viewer may not see it. */
  const read = async (collection: string, owner: string) => {
    try {
      const snap = await getDoc(ref(collection, owner))
      return snap.exists() ? snap.data() : null
    } catch (error) {
      // Any other failure must surface, or an edit could save over real text.
      if ((error as { code?: string }).code === 'permission-denied')
        return 'hidden' as const
      throw error
    }
  }
  const write = async (next: ProfileDetails) => {
    const { bio, links, banner, avatar } = next
    const batch = writeBatch(db)
    batch.set(ref('profile_about', uid), {
      bio,
      links,
      updated_at: serverTimestamp(),
    })
    batch.set(ref('profile_details', uid), {
      bio: '',
      links: [],
      banner,
      avatar,
      updated_at: serverTimestamp(),
    })
    await batch.commit()
  }
  return {
    /**
     * Missing and hidden documents read as the defaults. When you open your own
     * profile, a bio or links still in the old place are moved.
     */
    async get(owner: string): Promise<ProfileDetails> {
      const [detailsRead, aboutRead] = await Promise.all([
        read('profile_details', owner),
        read('profile_about', owner),
      ])
      const details = detailsRead === 'hidden' ? null : detailsRead
      const about = aboutRead === 'hidden' ? null : aboutRead
      const old = parseDetails(details ?? undefined)
      // Text in the old place wins if it is newer: a tab still open on the
      // old site saves there.
      const useOld =
        !about ||
        (Boolean(old.bio || old.links.length) &&
          millis(details?.updated_at) > millis(about.updated_at))
      const text = useOld ? old : parseDetails(about)
      const merged: ProfileDetails = {
        ...old,
        bio: text.bio,
        links: text.links,
        ...(detailsRead === 'hidden' && { photoHidden: true }),
      }
      if (owner === uid && (old.bio || old.links.length))
        await write(merged).catch(() => {})
      return merged
    },
    async save(input: ProfileDetails): Promise<ProfileDetails> {
      const next = checkDetails(input)
      await write(next)
      return next
    },
  }
}
