import { useCallback, useSyncExternalStore } from 'react'

/**
 * The people the signed-in visitor has blocked, shared by every page.
 *
 * It holds only what the visitor's own `users/{uid}/chat_blocks` records say:
 * the blocked people's ids, plus their usernames once those are known (comments
 * carry a username and no id). Nothing here reaches Firebase; the sync lives in
 * `services/blockSync.ts` and loads only for a signed-in visitor.
 */
export interface BlockedSnapshot {
  /** False until the first answer from the server, and while signed out. */
  ready: boolean
  /** True when the list could not be read, so nothing is hidden. */
  failed?: boolean
  uids: ReadonlySet<string>
  /** Lower-case usernames of blocked people, as far as they are known. */
  handles: ReadonlySet<string>
}

/**
 * The account that owns the starter items. Blocking it would empty the site, so
 * it has no Block button and a block on it is ignored. Nobody else can take
 * these usernames (`RESERVED_HANDLES`); `agentforge` is also its old id.
 */
export function isOfficialAccount(who: WhoIsIt): boolean {
  const handle = who.handle?.toLowerCase()
  return (
    who.uid === 'agentforge' ||
    handle === 'agentlemon' ||
    handle === 'agentforge'
  )
}

export interface WhoIsIt {
  uid?: string | null
  handle?: string | null
}

const EMPTY: BlockedSnapshot = {
  ready: false,
  uids: new Set(),
  handles: new Set(),
}

let snapshot: BlockedSnapshot = EMPTY
const listeners = new Set<() => void>()

export function setBlockedSnapshot(next: BlockedSnapshot) {
  snapshot = next
  for (const listener of listeners) listener()
}

export function clearBlockedSnapshot() {
  setBlockedSnapshot(EMPTY)
}

export function getBlockedSnapshot(): BlockedSnapshot {
  return snapshot
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function isBlockedUser(blocked: BlockedSnapshot, who: WhoIsIt): boolean {
  if (isOfficialAccount(who)) return false
  if (who.uid && blocked.uids.has(who.uid)) return true
  return Boolean(who.handle && blocked.handles.has(who.handle.toLowerCase()))
}

export function useBlockedUsers(): BlockedSnapshot {
  return useSyncExternalStore(subscribe, getBlockedSnapshot, getBlockedSnapshot)
}

/** True when this person is on the visitor's block list. */
export function useIsBlocked(who: WhoIsIt): boolean {
  return isBlockedUser(useBlockedUsers(), who)
}

/**
 * Drops what blocked people made. Pass a function that says who made each row.
 * With nobody blocked the same array comes back, so memoized lists stay stable.
 */
export function useWithoutBlocked() {
  const blocked = useBlockedUsers()
  return useCallback(
    <T>(rows: readonly T[], whoIs: (row: T) => WhoIsIt): T[] =>
      blocked.uids.size === 0 && blocked.handles.size === 0
        ? (rows as T[])
        : rows.filter((row) => !isBlockedUser(blocked, whoIs(row))),
    [blocked],
  )
}
