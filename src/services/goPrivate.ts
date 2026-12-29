/**
 * What changes when an account goes private: Public items and bookmarks move
 * to Friends. Nothing moves back when the account goes public again.
 */
import {
  collection,
  documentId,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  startAfter,
  where,
} from 'firebase/firestore'
import { setAgentVisibility } from './agents'
import { councilStore } from './councilStore'
import { getProfileSaves, saveProfileSaves } from './profileSaves'
import { setSkillVisibility } from './skills'

type Visibility = 'friends' | 'private'

export interface PublicThing {
  name: string
  /** Councils get a second try once their members have moved. */
  council?: boolean
  move: (to: Visibility) => Promise<unknown>
}

export interface PublicThings {
  /** Councils first: they are checked against members that are still public. */
  items: PublicThing[]
  bookmarks: boolean
  /** What could not be read. Going private must still work. */
  unchecked: string[]
}

/**
 * Reads own documents as stored. The item stores validate everything they
 * read, so one old or damaged item would hide all the others.
 */
async function own(name: 'agents' | 'skills' | 'councils', uid: string) {
  const { getFirebaseServices } = await import('../lib/firebase')
  const { db } = getFirebaseServices()
  const found: { id: string; name: string }[] = []
  let after: string | undefined
  for (let n = 0; n < 50; n += 1) {
    const page = await getDocsFromServer(
      query(
        collection(db, name),
        where('owner_uid', '==', uid),
        orderBy(documentId()),
        limit(20),
        ...(after ? [startAfter(after)] : []),
      ),
    )
    for (const snapshot of page.docs) {
      const data = snapshot.data()
      if (data.visibility === 'public')
        found.push({
          id: snapshot.id,
          name: String(data.title || data.name || snapshot.id),
        })
    }
    if (page.docs.length < 20) return found
    after = page.docs[page.docs.length - 1].id
  }
  throw new Error('Too many items to check.')
}

export async function findPublic(uid: string): Promise<PublicThings> {
  const unchecked: string[] = []
  const read = <T>(label: string, work: Promise<T>, empty: T) =>
    work.catch(() => {
      unchecked.push(label)
      return empty
    })
  const [groups, agents, skills, saves] = await Promise.all([
    read('your councils', own('councils', uid), []),
    read('your agents', own('agents', uid), []),
    read('your skills', own('skills', uid), []),
    read('your Bookmarks tab', getProfileSaves(uid), null),
  ])
  return {
    items: [
      ...groups.map(({ id, name }) => ({
        name,
        council: true,
        move: async (to: Visibility) =>
          (await councilStore()).setVisibility(id, to),
      })),
      ...agents.map(({ id, name }) => ({
        name,
        move: (to: Visibility) => setAgentVisibility(id, to),
      })),
      ...skills.map(({ id, name }) => ({
        name,
        move: (to: Visibility) => setSkillVisibility(id, to),
      })),
    ],
    bookmarks: saves?.visibility === 'public',
    unchecked,
  }
}

/** A stored Public bookmarks choice would apply again on a public account. */
export async function keepBookmarksFromPublic(uid: string) {
  const saves = await getProfileSaves(uid)
  if (saves?.visibility === 'public')
    await saveProfileSaves({ ...saves, visibility: 'friends' })
}

/**
 * Moves everything found. An item that cannot be shared with friends (for
 * example a failed safety check) is made Private instead. Returns the names of
 * whatever is still Public.
 */
export async function movePublic(
  uid: string,
  found: PublicThings,
): Promise<{ madePrivate: string[]; failed: string[] }> {
  const madePrivate: string[] = []
  const failed: string[] = []
  const settle = async (item: PublicThing) => {
    try {
      await item.move('friends')
    } catch {
      try {
        await item.move('private')
        madePrivate.push(item.name)
      } catch {
        failed.push(item.name)
      }
    }
  }
  // A council can be refused only because a member has not moved yet.
  const retry: PublicThing[] = []
  for (const item of found.items) {
    if (!item.council) await settle(item)
    else await item.move('friends').catch(() => retry.push(item))
  }
  for (const item of retry) await settle(item)
  if (found.bookmarks) {
    try {
      await keepBookmarksFromPublic(uid)
    } catch {
      failed.push('Bookmarks tab')
    }
  }
  return { madePrivate, failed }
}
