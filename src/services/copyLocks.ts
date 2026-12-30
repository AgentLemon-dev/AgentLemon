/**
 * The record of saved copies, kept true as copies are edited, shared, moved
 * and deleted (README section 4, 2026-12-29). Every edit and share path goes
 * through here, so a locked copy cannot slip its lock.
 */
import { lockedCopies, LOCKED_TEXT } from '../lib/pulled'
import {
  copiesOf,
  copyKey,
  linkMovedCopy,
  linkNewAddress,
  mentionsCopy,
  removeCopies,
  restoreEntry,
  type CopyKind,
  type SavedCopy,
} from '../lib/savedCopies'
import { createAtAddress } from '../lib/newAddress'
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

/** Is the signed-in person's own item at this address? */
async function ownsItem(kind: CopyKind, id: string): Promise<boolean> {
  try {
    const record =
      kind === 'agent'
        ? await (await import('./agents')).getAgentRecord(id)
        : kind === 'skill'
          ? await (await import('./skills')).getSkillRecord(id)
          : await (
              await (await import('./councilStore')).councilStore()
            ).get(id)
    if (!record) return false
    const { getFirebaseServices } = await import('../lib/firebase')
    return record.owner_uid === getFirebaseServices().auth.currentUser?.uid
  } catch (error) {
    // Refused means it is not mine: I can always read my own.
    if ((error as { code?: string }).code === 'permission-denied') return false
    throw error
  }
}

/**
 * My own copy of a public item, or null. A record can outlive the copy, so
 * each one is looked up. A failed lookup throws: it never means "no copy".
 */
export async function ownedCopy(
  copies: Readonly<Record<string, SavedCopy>>,
  kind: CopyKind,
  source: string,
): Promise<string | null> {
  for (const id of copiesOf(copies, kind, source))
    if (await ownsItem(kind, id)) return id
  return null
}

/**
 * Makes a copy of my item at a new web address (before the old one moves).
 * A locked copy is refused, and only a copy actually made stays linked.
 */
export async function createCopyAtAddress<Made>(
  kind: CopyKind,
  from: string,
  to: string,
  create: () => Promise<Made>,
): Promise<Made> {
  await assertUnlocked(kind, from)
  const store = await savedCopiesStore()
  const key = copyKey(kind, to)
  return createAtAddress<SavedCopy, Made>(
    {
      taken: `${kind[0].toUpperCase()}${kind.slice(1)} id is taken. You already have an item at ${to}.`,
      mine: () => ownsItem(kind, to),
      link: async () => {
        const doc = await store.load()
        const previous = doc.copies[key]
        if (doc.copies[copyKey(kind, from)])
          await store.change((current) =>
            linkNewAddress(current, copyKey(kind, from), key, new Date()),
          )
        return previous
      },
      restore: async (previous) => {
        if (!(await store.load()).copies[key] && !previous) return
        await store.change((current) =>
          restoreEntry(current, key, previous, new Date()),
        )
      },
    },
    create,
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
