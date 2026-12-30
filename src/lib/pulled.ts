/**
 * Items an admin removed as harmful (README section 4, 2026-12-29).
 *
 * `pulled_items/current` lists their `kind:id`. A saved copy of a listed item
 * is locked: it cannot be installed, shared or loaded, only deleted. Files a
 * person already installed on their own computer are out of reach.
 */
import {
  readSavedCopies,
  type CopyKey,
  type SavedCopiesDoc,
} from './savedCopies'

export function readPulled(value: unknown): ReadonlySet<string> {
  const keys = (value as { keys?: unknown } | undefined)?.keys
  return new Set(
    Array.isArray(keys)
      ? keys.filter((key): key is string => typeof key === 'string')
      : [],
  )
}

export const LOCKED_TEXT =
  'Removed as harmful. This copy is locked: it can’t be installed or shared. You can delete it.'

const reach = { private: 0, friends: 1, public: 2 } as const

/** A locked copy may only be made less visible. */
export function opensWider(
  from: keyof typeof reach,
  to: keyof typeof reach,
): boolean {
  return reach[to] > reach[from]
}

/** The person's own copies that are locked, including council copies. */
export function lockedCopies(
  doc: SavedCopiesDoc | null,
  pulled: ReadonlySet<string>,
): ReadonlySet<CopyKey> {
  const locked = new Set<CopyKey>()
  if (!doc || !readSavedCopies(doc)) return locked
  for (const [key, entry] of Object.entries(doc.copies)) {
    // A pulled council locks the members saved with it.
    const parent = entry.council ? doc.copies[entry.council] : undefined
    if (parent && pulled.has(parent.source)) locked.add(key as CopyKey)
    if (!pulled.has(entry.source)) continue
    locked.add(key as CopyKey)
    // A council that runs a pulled member is locked with it.
    if (entry.council) locked.add(entry.council)
  }
  return locked
}
