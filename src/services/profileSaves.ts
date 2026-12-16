import type { ProfileSaves } from '../lib/profileSaves'

async function store() {
  const [{ getFirebaseServices }, { createProfileSavesStore }] =
    await Promise.all([
      import('../lib/firebase'),
      import('./profileSavesStore'),
    ])
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  if (!auth.currentUser) throw new Error('Sign in to use Bookmarks')
  return createProfileSavesStore(db, auth.currentUser.uid)
}

/** Null when this person's Saved tab is hidden from you. */
export async function getProfileSaves(
  uid: string,
): Promise<ProfileSaves | null> {
  return (await store()).get(uid)
}

export async function saveProfileSaves(
  input: ProfileSaves,
): Promise<ProfileSaves> {
  return (await store()).save(input)
}
