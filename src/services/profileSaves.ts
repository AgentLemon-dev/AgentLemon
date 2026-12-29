import type {
  ProfileSaves,
  SavedKey,
  SavedVisibility,
} from '../lib/profileSaves'

async function store() {
  const [{ getFirebaseServices }, { createProfileSavesStore }] =
    await Promise.all([
      import('../lib/firebase'),
      import('./profileSavesStore'),
    ])
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  if (!auth.currentUser) throw new Error('Sign in to use your Liked list')
  return createProfileSavesStore(db, auth.currentUser.uid)
}

/** Keeps the Liked list in step with a thumbs up or its removal. */
export async function setLiked(
  key: SavedKey,
  liked: boolean,
): Promise<ProfileSaves> {
  return (await store()).set(key, liked)
}

/** Null when this person's Liked list is hidden from you. */
export async function getProfileSaves(
  uid: string,
): Promise<ProfileSaves | null> {
  return (await store()).get(uid)
}

export async function setLikedVisibility(
  visibility: SavedVisibility,
): Promise<ProfileSaves> {
  return (await store()).setVisibility(visibility)
}
