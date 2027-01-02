import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  documentId,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'
import {
  clearBrowserMemory,
  forgetSignIn,
  testAccountId,
  type TestAccountMode,
} from '@/lib/testAccounts'
import { getFirebaseServices } from '@/lib/firebase'
import { wipeProfileRecords } from '../lib/profileWipe'
import { readOfficialUid } from '@/services/officialAccount'

export interface TestAccountEntry {
  email: string
  mode: TestAccountMode
  wiped_at: Date | null
}

const PAGE = 20
const MAX_ROUNDS = 50

function entryRef(email: string) {
  const id = testAccountId(email)
  if (!id) throw new Error('Enter a full email address.')
  return doc(getFirebaseServices().db, 'test_accounts', id)
}

/** Admin only. Rules refuse everyone else. */
export async function listTestAccounts(): Promise<TestAccountEntry[]> {
  const { db } = getFirebaseServices()
  const result = await getDocs(
    query(collection(db, 'test_accounts'), orderBy(documentId()), limit(50)),
  )
  return result.docs.map((row) => {
    const data = row.data() as {
      mode?: unknown
      wiped_at?: { toDate?: () => Date }
    }
    return {
      email: row.id,
      mode: data.mode === 'once' ? 'once' : 'always',
      wiped_at: data.wiped_at?.toDate?.() ?? null,
    }
  })
}

/** Admin only. Adding an email again changes its mode and keeps its wipe time. */
export async function addTestAccount(email: string, mode: TestAccountMode) {
  await setDoc(
    entryRef(email),
    { mode, updated_at: serverTimestamp() },
    { merge: true },
  )
}

export async function removeTestAccount(email: string) {
  await deleteDoc(entryRef(email))
}

interface Signer {
  uid: string
  email: string
  emailVerified: boolean
}

/**
 * Called once per sign-in (the caller checks isNewSignIn first). If an admin
 * listed this verified email, wipes the account so it starts over and returns
 * true. Everyone else costs one read on sign-in and nothing on page loads.
 */
export async function resetIfTestAccount(user: Signer): Promise<boolean> {
  if (!user.emailVerified) return false
  const id = testAccountId(user.email)
  if (!id) return false
  let mode: TestAccountMode
  try {
    const snap = await getDoc(entryRef(id))
    if (!snap.exists()) return false
    mode = snap.data().mode === 'once' ? 'once' : 'always'
  } catch {
    // The check itself failed, not "this is not a test account": ask again
    // on the next page load instead of waiting for the next sign-in.
    forgetSignIn(user.uid)
    return false
  }
  // The official account is never wiped, listed or not. If the setting cannot
  // be read, nothing is wiped: ask again on the next page load.
  try {
    if ((await readOfficialUid()) === user.uid) return false
  } catch {
    forgetSignIn(user.uid)
    return false
  }
  const problems = await wipeOwnAccount(user.uid)
  clearBrowserMemory(user.uid)
  try {
    if (mode === 'once') await deleteDoc(entryRef(id))
    else await updateDoc(entryRef(id), { wiped_at: serverTimestamp() })
  } catch {
    /* The wipe stands; only the bookkeeping failed. */
  }
  if (problems.length > 0)
    console.warn('Test account reset left some data behind:', problems)
  return true
}

/** Deletes everything this signed-in account owns. Returns what could not be removed. */
export async function wipeOwnAccount(uid: string): Promise<string[]> {
  const problems: string[] = []
  async function step(name: string, run: () => Promise<unknown>) {
    try {
      await run()
    } catch (error) {
      problems.push(`${name}: ${(error as Error).message}`)
    }
  }
  /** Delete one page at a time, always asking again from the start. */
  async function drain<T extends { id: string }>(
    name: string,
    list: () => Promise<{ items: T[] }>,
    remove: (item: T) => Promise<unknown>,
  ) {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      let items: T[]
      try {
        items = (await list()).items
      } catch (error) {
        problems.push(`${name}: ${(error as Error).message}`)
        return
      }
      if (items.length === 0) return
      let removed = 0
      for (const item of items) {
        try {
          await remove(item)
          removed += 1
        } catch (error) {
          problems.push(`${name} ${item.id}: ${(error as Error).message}`)
        }
      }
      if (removed === 0) return
    }
  }

  const agents = await import('./agents')
  const skills = await import('./skills')
  const follows = await import('./follows')
  const { councilStore } = await import('./councilStore')
  const councils = await councilStore()

  await drain(
    'agents',
    () => agents.listMyAgents(PAGE),
    (a) => agents.deleteAgent(a.id),
  )
  await drain(
    'skills',
    () => skills.listMySkills(PAGE),
    (s) => skills.deleteSkill(s.id),
  )
  await drain(
    'councils',
    () => councils.listMine(),
    (c) => councils.delete(c.id),
  )
  for (const status of ['active', 'pending'] as const) {
    await drain(
      'followers',
      () => follows.listFollowers(uid, status, 50),
      (f) => follows.removeFollower(f.follower_uid),
    )
    await drain(
      'following',
      () => follows.listFollowing(status, 50),
      (f) => follows.unfollowUser(f.target_uid),
    )
  }

  const { db } = getFirebaseServices()
  await step('chat blocks', async () => {
    const blocks = await getDocs(collection(db, 'users', uid, 'chat_blocks'))
    await Promise.all(blocks.docs.map((b) => deleteDoc(b.ref)))
  })
  for (const name of [
    'preferences',
    'stacks',
    'stack_activity',
    'address_retiring',
    'stack_pins',
    'bell_seen',
    'work_categories',
    'saved_copies',
    'terms_agreement',
  ])
    await step(name, () => deleteDoc(doc(db, 'users', uid, 'private', name)))
  await step('profile pictures', async () => {
    if (!(await getDoc(doc(db, 'config/pictures'))).exists()) return
    const { removePicture } = await import('./pictures')
    await setDoc(doc(db, 'picture_wipes', uid), { at: serverTimestamp() })
    const { wakeJobs } = await import('./wakeJobs')
    wakeJobs({ kind: 'picture', id: 'wipe' })
    await Promise.all([
      removePicture(uid, 'photo'),
      removePicture(uid, 'banner'),
    ])
  })
  await wipeProfileRecords(async (name) => {
    const before = problems.length
    await step(name, () => deleteDoc(doc(db, name, uid)))
    return problems.length === before
  })

  // The username and the profile go together, so the name is free again.
  await step('profile', async () => {
    const profile = await getDoc(doc(db, 'users', uid))
    const batch = writeBatch(db)
    if (profile.exists()) {
      batch.delete(doc(db, 'handles', profile.data().handle as string))
      batch.delete(profile.ref)
    }
    batch.delete(doc(db, 'human_checks', uid))
    await batch.commit()
  })
  return problems
}
