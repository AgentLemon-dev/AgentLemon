import {
  clearBlockedSnapshot,
  getBlockedSnapshot,
  isOfficialAccount,
  setBlockedSnapshot,
} from '@/lib/blockedUsers'
import { setChatBlock, watchChatBlocks } from './chat'
import { getProfile, getProfileByHandle } from './profiles'

/**
 * Keeps the shared block list (`lib/blockedUsers`) in step with the visitor's
 * `users/{uid}/chat_blocks` records. Rooms and the rest of the site use the same
 * records, so a block made anywhere applies everywhere (README section 4).
 * No new stored record or field: this only reads and writes `chat_blocks`.
 */
const handleOf = new Map<string, string>()

/** How long the list may take before Settings says it could not load. */
const LOAD_TIMEOUT_MS = 8000

function publish(uids: string[]) {
  const set = new Set(
    uids.filter(
      (uid) => !isOfficialAccount({ uid, handle: handleOf.get(uid) }),
    ),
  )
  const handles = new Set<string>()
  for (const uid of set) {
    const handle = handleOf.get(uid)
    if (handle) handles.add(handle)
  }
  setBlockedSnapshot({ ready: true, uids: set, handles })
}

/** Starts watching; returns the function that stops it. */
export function startBlockSync(uid: string): () => void {
  let active = true
  let current: string[] = []
  const fail = () => {
    if (active && !getBlockedSnapshot().ready)
      setBlockedSnapshot({ ...getBlockedSnapshot(), failed: true })
  }
  // Offline, the listener neither answers nor errors, so give up after a while.
  // A later answer still replaces the failure.
  const timer = setTimeout(fail, LOAD_TIMEOUT_MS)
  const unwatch = watchChatBlocks(
    uid,
    (uids) => {
      if (!active) return
      clearTimeout(timer)
      current = uids
      publish(uids)
      // Comments name a username, not an id, so learn the usernames too.
      void Promise.all(
        uids
          .filter((blocked) => !handleOf.has(blocked))
          .map(async (blocked) => {
            const profile = await getProfile(blocked).catch(() => null)
            if (profile) handleOf.set(blocked, profile.handle.toLowerCase())
          }),
      ).then(() => {
        if (active && current === uids) publish(uids)
      })
    },
    // The site then shows everything, and Settings says so.
    fail,
  )
  return () => {
    active = false
    clearTimeout(timer)
    unwatch()
    clearBlockedSnapshot()
  }
}

/** Blocks a person, who may be given by id or only by username. */
export async function blockPerson(
  me: string,
  who: { uid?: string | null; handle?: string | null },
): Promise<{ uid: string; handle: string | null }> {
  let uid = who.uid ?? null
  const handle = who.handle?.toLowerCase() ?? null
  if (!uid && handle) uid = (await getProfileByHandle(handle))?.uid ?? null
  if (!uid) throw new Error('That person could not be found.')
  if (uid === me) throw new Error('You cannot block yourself.')
  if (handle) handleOf.set(uid, handle)
  await setChatBlock(me, uid, true)
  return { uid, handle }
}

export async function unblockPerson(me: string, uid: string): Promise<void> {
  await setChatBlock(me, uid, false)
  const blocked = getBlockedSnapshot()
  if (blocked.uids.has(uid)) {
    const uids = [...blocked.uids].filter((id) => id !== uid)
    publish(uids)
  }
}
