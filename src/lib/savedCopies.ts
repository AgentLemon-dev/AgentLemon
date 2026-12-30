/**
 * Where saved copies came from (README section 4, 2026-12-29).
 *
 * `users/{uid}/private/saved_copies` is owner-only. Save makes a private copy
 * of a public item; this remembers the original, so the bell can say when it
 * changes. The copy itself gets no extra field and never changes by itself.
 */
import { compareVersions } from './semver'

export const SAVED_COPIES_SCHEMA_VERSION = 1
export const MAX_SAVED_COPIES = 600

export type CopyKind = 'agent' | 'skill' | 'council'
export type CopyKey = `${CopyKind}:${string}`

export interface SavedCopy {
  /** The public original, `kind:id`. */
  source: CopyKey
  /** The original's version that was copied. */
  version: string
  /** The newest version the person has answered "Keep mine" or "Save both" to. */
  seen?: string
  /** Display name of the original when saved. */
  name: string
  /** Author credit. */
  author: string
  /** For a member copy: the council copy it was saved with. */
  council?: CopyKey
  /** False after "Save both": only the newer copy gets notices. */
  follow: boolean
  /** ISO 8601. */
  saved_at: string
}

export interface SavedCopiesDoc {
  saved_copies_schema_version: typeof SAVED_COPIES_SCHEMA_VERSION
  copies: Record<CopyKey, SavedCopy>
  /** ISO 8601. */
  updated_at: string
}

export const copyKey = (kind: CopyKind, id: string): CopyKey => `${kind}:${id}`

export function splitKey(key: CopyKey): { kind: CopyKind; id: string } {
  const at = key.indexOf(':')
  return { kind: key.slice(0, at) as CopyKind, id: key.slice(at + 1) }
}

export function emptyCopies(now: Date): SavedCopiesDoc {
  return {
    saved_copies_schema_version: SAVED_COPIES_SCHEMA_VERSION,
    copies: {},
    updated_at: now.toISOString(),
  }
}

const KEY = /^(agent|skill|council):[A-Za-z0-9][A-Za-z0-9._-]{0,1499}$/
const isKey = (value: unknown): value is CopyKey =>
  typeof value === 'string' && KEY.test(value)
const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max

function validEntry(value: unknown): value is SavedCopy {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  const allowed = [
    'source',
    'version',
    'seen',
    'name',
    'author',
    'council',
    'follow',
    'saved_at',
  ]
  return (
    Object.keys(entry).every((name) => allowed.includes(name)) &&
    isKey(entry.source) &&
    isText(entry.version, 40) &&
    (entry.seen === undefined || isText(entry.seen, 40)) &&
    isText(entry.name, 200) &&
    isText(entry.author, 100) &&
    (entry.council === undefined || isKey(entry.council)) &&
    typeof entry.follow === 'boolean' &&
    isText(entry.saved_at, 40)
  )
}

/** Strict reader. Returns null for anything that is not a valid document. */
export function readSavedCopies(value: unknown): SavedCopiesDoc | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  if (
    Object.keys(raw).length !== 3 ||
    raw.saved_copies_schema_version !== SAVED_COPIES_SCHEMA_VERSION ||
    !isText(raw.updated_at, 40) ||
    typeof raw.copies !== 'object' ||
    raw.copies === null ||
    Array.isArray(raw.copies)
  )
    return null
  const entries = Object.entries(raw.copies)
  if (
    entries.length > MAX_SAVED_COPIES ||
    !entries.every(([key, entry]) => KEY.test(key) && validEntry(entry))
  )
    return null
  return raw as unknown as SavedCopiesDoc
}

/**
 * The ids recorded as copies of one original, best first: the one that gets
 * notices, then the newest. A member that came with a saved council belongs to
 * that council, so it does not count as a copy of the item by itself.
 */
export function copiesOf(
  copies: Readonly<Record<string, SavedCopy>>,
  kind: CopyKind,
  id: string,
): string[] {
  const source = copyKey(kind, id)
  return (Object.entries(copies) as [CopyKey, SavedCopy][])
    .filter(([, entry]) => entry.source === source && !entry.council)
    .sort(
      ([, a], [, b]) =>
        Number(b.follow) - Number(a.follow) ||
        b.saved_at.localeCompare(a.saved_at),
    )
    .map(([key]) => splitKey(key).id)
}

export function addCopies(
  doc: SavedCopiesDoc,
  added: Partial<Record<CopyKey, SavedCopy>>,
  now: Date,
): SavedCopiesDoc {
  const copies = { ...doc.copies, ...added } as Record<CopyKey, SavedCopy>
  if (Object.keys(copies).length > MAX_SAVED_COPIES)
    throw new Error(`You can keep at most ${MAX_SAVED_COPIES} saved copies.`)
  return { ...doc, copies, updated_at: now.toISOString() }
}

/** "Keep mine": stay quiet until the original changes again. */
export function markSeenCopies(
  doc: SavedCopiesDoc,
  seen: ReadonlyMap<CopyKey, string>,
  now: Date,
  follow = true,
): SavedCopiesDoc {
  const copies = { ...doc.copies }
  for (const [key, version] of seen) {
    const entry = copies[key]
    if (entry) copies[key] = { ...entry, seen: version, follow }
  }
  return { ...doc, copies, updated_at: now.toISOString() }
}

export interface CurrentOriginal {
  version: string
  updated?: string
}

export interface CopyUpdate {
  /** The copy the notice is about. A council's members roll up into it. */
  key: CopyKey
  name: string
  author: string
  source: CopyKey
  from: string
  to: string
  updated: string
  /** Every copy the choice applies to, with the version it would move to. */
  parts: { key: CopyKey; source: CopyKey; from: string; to: string }[]
}

/**
 * Copies whose original has a newer public version. `owned` lists the copies
 * that still exist, when known. An original that is no longer public says
 * nothing: the copy simply stays as it is.
 */
export function findCopyUpdates(
  doc: SavedCopiesDoc,
  current: ReadonlyMap<CopyKey, CurrentOriginal>,
  owned?: ReadonlySet<CopyKey>,
): CopyUpdate[] {
  const groups = new Map<CopyKey, CopyUpdate>()
  for (const [key, entry] of Object.entries(doc.copies) as [
    CopyKey,
    SavedCopy,
  ][]) {
    if (!entry.follow || (owned && !owned.has(key))) continue
    const latest = current.get(entry.source)
    if (!latest) continue
    const known = entry.seen ?? entry.version
    if (compareVersions(latest.version, known) <= 0) continue
    const head =
      entry.council && doc.copies[entry.council] ? entry.council : key
    const top = doc.copies[head]!
    const group = groups.get(head) ?? {
      key: head,
      name: top.name,
      author: top.author,
      source: top.source,
      from: top.version,
      to: current.get(top.source)?.version ?? top.version,
      updated: '',
      parts: [],
    }
    group.parts.push({
      key,
      source: entry.source,
      from: entry.version,
      to: latest.version,
    })
    if ((latest.updated ?? '') > group.updated)
      group.updated = latest.updated ?? ''
    groups.set(head, group)
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.updated.localeCompare(a.updated) || a.name.localeCompare(b.name),
  )
}

/**
 * A copy was saved under a new web address: its record goes with it, and so do
 * the council pointers. The old record stays until the old copy is deleted.
 */
export function linkMovedCopy(
  doc: SavedCopiesDoc,
  from: CopyKey,
  to: CopyKey,
  now: Date,
): SavedCopiesDoc {
  const copies = { ...doc.copies }
  if (copies[from]) copies[to] = copies[from]
  for (const [key, entry] of Object.entries(copies) as [CopyKey, SavedCopy][])
    if (entry.council === from) copies[key] = { ...entry, council: to }
  return addCopies(doc, copies, now)
}

/**
 * Link the new address before the copy is made there, so it can never exist
 * unrecorded. Council pointers move later, with linkMovedCopy.
 */
export function linkNewAddress(
  doc: SavedCopiesDoc,
  from: CopyKey,
  to: CopyKey,
  now: Date,
): SavedCopiesDoc {
  const entry = doc.copies[from]
  return entry ? addCopies(doc, { [to]: entry }, now) : doc
}

/** Put one address's record back to what it was. */
export function restoreEntry(
  doc: SavedCopiesDoc,
  key: CopyKey,
  previous: SavedCopy | undefined,
  now: Date,
): SavedCopiesDoc {
  const copies = { ...doc.copies }
  if (previous) copies[key] = previous
  else delete copies[key]
  return { ...doc, copies, updated_at: now.toISOString() }
}

/** Forget deleted copies. Members of a deleted council stand on their own. */
export function removeCopies(
  doc: SavedCopiesDoc,
  keys: readonly CopyKey[],
  now: Date,
): SavedCopiesDoc {
  const gone = new Set(keys)
  const copies = {} as Record<CopyKey, SavedCopy>
  for (const [key, entry] of Object.entries(doc.copies) as [
    CopyKey,
    SavedCopy,
  ][]) {
    if (gone.has(key)) continue
    if (entry.council && gone.has(entry.council)) {
      const alone = { ...entry }
      delete alone.council
      copies[key] = alone
    } else copies[key] = entry
  }
  return { ...doc, copies, updated_at: now.toISOString() }
}

/** True when the record mentions this copy at all. */
export const mentionsCopy = (doc: SavedCopiesDoc, key: CopyKey) =>
  Object.entries(doc.copies).some(
    ([name, entry]) => name === key || entry.council === key,
  )

/**
 * The author dropped these members from their council. My copies stay as
 * ordinary saved copies, quiet about the version already shown.
 */
export function detachMembers(
  doc: SavedCopiesDoc,
  dropped: ReadonlyMap<CopyKey, string | undefined>,
  now: Date,
): SavedCopiesDoc {
  const copies = { ...doc.copies }
  for (const [key, seen] of dropped) {
    const entry = copies[key]
    if (!entry) continue
    const alone = { ...entry, ...(seen ? { seen } : {}) }
    delete alone.council
    copies[key] = alone
  }
  return { ...doc, copies, updated_at: now.toISOString() }
}
