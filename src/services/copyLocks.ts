/**
 * The record of saved copies, kept true as copies are edited, shared, moved
 * and deleted (README section 4, 2026-12-29). Every edit and share path goes
 * through here, so a locked copy cannot slip its lock.
 */
import { lockedCopies, LOCKED_TEXT } from '../lib/pulled'
import {
  copyKey,
  linkMovedCopy,
  linkNewAddress,
  mentionsCopy,
  removeCopies,
  type CopyKind,
} from '../lib/savedCopies'
import { savedCopiesStore } from './savedCopiesStore'

export async function isLocked(kind: CopyKind, id: string): Promise<boolean> {
  const store = await savedCopiesStore()
  const doc = await store.load()
  if (Object.keys(doc.copies).length === 0) return false
  return lockedCopies(doc, await store.pulled()).has(copyKey(kind, id))
}

export async function assertUnlocked(
  kind: CopyKind,
  id: string,
): Promise<void> {
  if (await isLocked(kind, id)) throw new Error(LOCKED_TEXT)
}

/** Before sharing at a new address: refuse a locked copy, link the address. */
export async function prepareMove(
  kind: CopyKind,
  from: string,
  to: string,
): Promise<void> {
  await assertUnlocked(kind, from)
  const store = await savedCopiesStore()
  const key = copyKey(kind, from)
  if (!(await store.load()).copies[key]) return
  await store.change((doc) =>
    linkNewAddress(doc, key, copyKey(kind, to), new Date()),
  )
}

export async function moveCopyRecord(
  kind: CopyKind,
  from: string,
  to: string,
): Promise<void> {
  const store = await savedCopiesStore()
  const key = copyKey(kind, from)
  if (!mentionsCopy(await store.load(), key)) return
  await store.change((doc) =>
    linkMovedCopy(doc, key, copyKey(kind, to), new Date()),
  )
}

/** Best effort: a leftover record only takes up one of the 600 places. */
export async function forgetCopy(kind: CopyKind, id: string): Promise<void> {
  try {
    const store = await savedCopiesStore()
    const key = copyKey(kind, id)
    if (!mentionsCopy(await store.load(), key)) return
    await store.change((doc) => removeCopies(doc, [key], new Date()))
  } catch (error) {
    console.warn('Could not forget a deleted copy.', error)
  }
}
