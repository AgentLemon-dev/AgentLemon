/**
 * Work categories for the Stacks page (README section 4, 2026-12-13).
 *
 * `users/{uid}/private/work_categories` is owner-only. It groups the user's
 * own items by the work they belong to and remembers which items are hidden.
 * This record is separate from AI coverage and the connector. It stays
 * private and is never exported.
 *
 * One optional primary category per item key (`kind:id`, no version). An item
 * with no mapping is in No stack. Older readers require every stored
 * assignment to reference an existing category.
 */

export const WORK_CATEGORIES_SCHEMA_VERSION = 1
export const MAX_CATEGORIES = 32
export const MAX_CATEGORY_NAME = 36
export const MAX_ASSIGNMENTS = 600
export const UNSORTED = 'unsorted'
const HIDDEN_CATEGORY = { id: 'cStackHidden', name: 'Hidden' }
const HIDDEN_KEY = /^(agent|skill|council):Hidden\./
const FIRESTORE_FIELD_MAX = 1500

export type WorkItemKind = 'agent' | 'skill' | 'council'
export type WorkItemKey = `${WorkItemKind}:${string}`

export interface WorkCategory {
  /** Stable id, never reused. */
  id: string
  name: string
}

export interface WorkCategoriesDoc {
  schema_version: typeof WORK_CATEGORIES_SCHEMA_VERSION
  categories: WorkCategory[]
  /** Item keys and hidden markers, each pointing to an existing category id. */
  by_item: Record<string, string>
  /** ISO 8601. */
  updated_at: string
}

export const workItemKey = (kind: WorkItemKind, id: string): WorkItemKey =>
  `${kind}:${id}`

export function emptyWorkCategories(now: Date): WorkCategoriesDoc {
  return {
    schema_version: WORK_CATEGORIES_SCHEMA_VERSION,
    categories: [],
    by_item: {},
    updated_at: now.toISOString(),
  }
}

const ITEM_KEY = /^(agent|skill|council):[A-Za-z0-9][A-Za-z0-9._-]{0,1499}$/
const CATEGORY_ID = /^c[A-Za-z0-9]{1,23}$/

/** Collapse spaces and trim. Control characters become spaces. */
export function normalizeCategoryName(name: string): string {
  return name
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export type NameProblem = 'blank' | 'too_long' | 'reserved' | 'duplicate'

/** Why a name cannot be used, or null. `ignoreId` skips the category being renamed. */
export function categoryNameProblem(
  doc: WorkCategoriesDoc,
  raw: string,
  ignoreId?: string,
): NameProblem | null {
  const name = normalizeCategoryName(raw)
  if (!name) return 'blank'
  if (name.length > MAX_CATEGORY_NAME) return 'too_long'
  const lower = name.toLowerCase()
  const keepingLegacyName = doc.categories.some(
    ({ id, name }) => id === ignoreId && name.toLowerCase() === lower,
  )
  if (lower === 'hidden' && !keepingLegacyName) return 'reserved'
  if (['unsorted', 'no category', 'no stack'].includes(lower)) return 'reserved'
  if (
    doc.categories.some(
      (category) =>
        category.id !== ignoreId && category.name.toLowerCase() === lower,
    )
  )
    return 'duplicate'
  return null
}

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max

/** Strict reader. Returns null for anything that is not a valid document. */
export function readWorkCategories(value: unknown): WorkCategoriesDoc | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  if (
    Object.keys(raw).length !== 4 ||
    raw.schema_version !== WORK_CATEGORIES_SCHEMA_VERSION ||
    !isText(raw.updated_at, 40) ||
    !Array.isArray(raw.categories) ||
    raw.categories.length > MAX_CATEGORIES ||
    typeof raw.by_item !== 'object' ||
    raw.by_item === null ||
    Array.isArray(raw.by_item)
  )
    return null
  const ids = new Set<string>()
  const names = new Set<string>()
  const categories: WorkCategory[] = []
  for (const entry of raw.categories) {
    if (typeof entry !== 'object' || entry === null) return null
    const category = entry as Record<string, unknown>
    if (
      Object.keys(category).length !== 2 ||
      typeof category.id !== 'string' ||
      !CATEGORY_ID.test(category.id) ||
      typeof category.name !== 'string' ||
      category.name !== normalizeCategoryName(category.name) ||
      !isText(category.name, MAX_CATEGORY_NAME) ||
      category.name.toLowerCase() === 'unsorted'
    )
      return null
    const lower = category.name.toLowerCase()
    if (ids.has(category.id) || names.has(lower)) return null
    ids.add(category.id)
    names.add(lower)
    categories.push({ id: category.id, name: category.name })
  }
  const entries = Object.entries(raw.by_item as Record<string, unknown>)
  if (entries.length > MAX_ASSIGNMENTS) return null
  const by_item: Record<string, string> = {}
  for (const [key, id] of entries) {
    // A dangling reference is invalid, not repaired: a partial write must
    // never be mistaken for a clean document.
    if (!ITEM_KEY.test(key) || typeof id !== 'string' || !ids.has(id))
      return null
    by_item[key] = id
  }
  return {
    schema_version: WORK_CATEGORIES_SCHEMA_VERSION,
    categories,
    by_item,
    updated_at: raw.updated_at as string,
  }
}

function touch(doc: WorkCategoriesDoc, now: Date): WorkCategoriesDoc {
  return { ...doc, updated_at: now.toISOString() }
}

/** A stable id that cannot reuse the address of a deleted shared stack. */
function newCategoryId(doc: WorkCategoriesDoc): string {
  let id: string
  do {
    id = 'c' + crypto.randomUUID().replaceAll('-', '').slice(0, 23)
  } while (doc.categories.some((category) => category.id === id))
  return id
}

/** Hidden markers use an ID prefix that real item addresses cannot contain. */
function hiddenKey(key: WorkItemKey) {
  const marker = key.replace(':', ':Hidden.')
  if (marker.length <= FIRESTORE_FIELD_MAX) return marker

  // Older items saved by a connector can have much longer addresses than the
  // site's address picker allows. Pack eight slug characters into seven
  // characters from the wider alphabet that work_categories accepts.
  const start = key.indexOf(':') + 1
  const id = key.slice(start)
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) return marker
  const slug = '0123456789abcdefghijklmnopqrstuvwxyz-'
  const packed =
    '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_-'
  const full = id.length - (id.length % 8)
  let encoded = ''
  for (let offset = 0; offset < full; offset += 8) {
    let value = 0
    for (const char of id.slice(offset, offset + 8))
      value = value * slug.length + slug.indexOf(char)
    let block = ''
    for (let digit = 0; digit < 7; digit++) {
      block = packed[value % packed.length] + block
      value = Math.floor(value / packed.length)
    }
    encoded += block
  }
  return `${key.slice(0, start)}Hidden.${id.length}.${encoded}${id.slice(full)}`
}

export const workStacks = (doc: WorkCategoriesDoc) =>
  doc.categories.filter(({ id }) => id !== HIDDEN_CATEGORY.id)

export function isWorkItemHidden(doc: WorkCategoriesDoc, key: WorkItemKey) {
  // An explicit placement from an older open tab takes precedence.
  return (
    !Object.hasOwn(doc.by_item, key) &&
    Object.hasOwn(doc.by_item, hiddenKey(key))
  )
}

export class CategoryError extends Error {
  constructor(
    readonly reason:
      | NameProblem
      | 'limit'
      | 'missing'
      | 'changed'
      | 'hide_limit'
      | 'hide_address',
  ) {
    super(reason)
  }
}

/** Keep the old document shape. Markers point to a real category, with a
 * reserved entry only when there are no ordinary stacks. This keeps all 32
 * slots available and gives older clients a valid document. */
function rehomeHidden(
  doc: WorkCategoriesDoc,
  categories: WorkCategory[],
  now: Date,
): WorkCategoriesDoc {
  const by_item = { ...doc.by_item }
  const anchor = categories[0] ?? HIDDEN_CATEGORY
  let hasMarkers = false
  for (const [key, target] of Object.entries(by_item)) {
    if (HIDDEN_KEY.test(key)) {
      hasMarkers = true
      by_item[key] = anchor.id
    } else if (target === HIDDEN_CATEGORY.id) {
      // An older open tab could pick the placeholder as an ordinary stack.
      delete by_item[key]
    }
  }
  return touch(
    {
      ...doc,
      categories: !categories.length && hasMarkers ? [anchor] : categories,
      by_item,
    },
    now,
  )
}

export type WorkItemPlacement = readonly [key: WorkItemKey, stackId: string]

/** Hide only the items the confirmation named, using the placements it showed. */
export function hideWorkItems(
  doc: WorkCategoriesDoc,
  items: readonly WorkItemPlacement[],
  now: Date,
): WorkCategoriesDoc {
  if (!items.length) return doc
  const by_item = { ...doc.by_item }
  const anchor = workStacks(doc)[0] ?? HIDDEN_CATEGORY
  for (const [key, previous] of items) {
    if (
      isWorkItemHidden(doc, key) ||
      (doc.by_item[key] ?? UNSORTED) !== previous
    )
      throw new CategoryError('changed')
    const marker = hiddenKey(key)
    if (marker.length > FIRESTORE_FIELD_MAX || !ITEM_KEY.test(marker))
      throw new CategoryError('hide_address')
    delete by_item[key]
    by_item[marker] = anchor.id
  }
  if (Object.keys(by_item).length > MAX_ASSIGNMENTS)
    throw new CategoryError('hide_limit')
  return rehomeHidden({ ...doc, by_item }, workStacks(doc), now)
}

/** Restore hidden items to the specified stacks. Show again uses No stack. */
export function restoreWorkItems(
  doc: WorkCategoriesDoc,
  items: readonly WorkItemPlacement[],
  now: Date,
): WorkCategoriesDoc {
  const by_item = { ...doc.by_item }
  const categories = workStacks(doc)
  for (const [key, target] of items) {
    if (!isWorkItemHidden(doc, key)) continue
    if (target !== UNSORTED && !categories.some(({ id }) => id === target))
      throw new CategoryError('missing')
    delete by_item[hiddenKey(key)]
    if (target !== UNSORTED) by_item[key] = target
  }
  return rehomeHidden({ ...doc, by_item }, categories, now)
}

export function addCategory(
  doc: WorkCategoriesDoc,
  rawName: string,
  now: Date,
): WorkCategoriesDoc {
  const problem = categoryNameProblem(doc, rawName)
  if (problem) throw new CategoryError(problem)
  const categories = workStacks(doc)
  if (categories.length >= MAX_CATEGORIES) throw new CategoryError('limit')
  return rehomeHidden(
    doc,
    [
      ...categories,
      { id: newCategoryId(doc), name: normalizeCategoryName(rawName) },
    ],
    now,
  )
}

export function renameCategory(
  doc: WorkCategoriesDoc,
  id: string,
  rawName: string,
  now: Date,
): WorkCategoriesDoc {
  if (!workStacks(doc).some((category) => category.id === id))
    throw new CategoryError('missing')
  const problem = categoryNameProblem(doc, rawName, id)
  if (problem) throw new CategoryError(problem)
  return touch(
    {
      ...doc,
      categories: doc.categories.map((category) =>
        category.id === id
          ? { id, name: normalizeCategoryName(rawName) }
          : category,
      ),
    },
    now,
  )
}

/** Delete a category. Its items go back to Unsorted in the same write. */
export function deleteCategory(
  doc: WorkCategoriesDoc,
  id: string,
  now: Date,
): WorkCategoriesDoc {
  if (!workStacks(doc).some((category) => category.id === id))
    throw new CategoryError('missing')
  const by_item: Record<string, string> = {}
  for (const [key, value] of Object.entries(doc.by_item))
    if (value !== id || HIDDEN_KEY.test(key)) by_item[key] = value
  return rehomeHidden(
    { ...doc, by_item },
    workStacks(doc).filter((category) => category.id !== id),
    now,
  )
}

/** Move an item to a category, or to Unsorted with `UNSORTED`. */
export function moveToCategory(
  doc: WorkCategoriesDoc,
  key: WorkItemKey,
  target: string,
  now: Date,
): WorkCategoriesDoc {
  const by_item = { ...doc.by_item }
  const marker = hiddenKey(key)
  const hadMarker = Object.hasOwn(by_item, marker)
  delete by_item[marker]
  if (target === UNSORTED) delete by_item[key]
  else {
    if (!workStacks(doc).some((category) => category.id === target))
      throw new CategoryError('missing')
    if (!(key in by_item) && Object.keys(by_item).length >= MAX_ASSIGNMENTS)
      throw new CategoryError('limit')
    by_item[key] = target
  }
  return hadMarker
    ? rehomeHidden({ ...doc, by_item }, workStacks(doc), now)
    : touch({ ...doc, by_item }, now)
}

export interface CategoryGroup {
  /** A category id, or `UNSORTED`. */
  id: string
  name: string
  keys: WorkItemKey[]
}

/**
 * Group visible items. Every visible item appears in exactly one group.
 * Mappings for items that no longer exist are ignored. Empty stacks are listed; No stack
 * is listed only when it holds something.
 */
export function groupItems(
  doc: WorkCategoriesDoc,
  items: readonly { kind: WorkItemKind; id: string }[],
): CategoryGroup[] {
  const groups = new Map<string, CategoryGroup>(
    workStacks(doc).map((category) => [
      category.id,
      { id: category.id, name: category.name, keys: [] },
    ]),
  )
  const unsorted: CategoryGroup = {
    id: UNSORTED,
    name: 'No stack',
    keys: [],
  }
  const seen = new Set<string>()
  for (const item of items) {
    const key = workItemKey(item.kind, item.id)
    if (seen.has(key) || isWorkItemHidden(doc, key)) continue
    seen.add(key)
    const group = groups.get(doc.by_item[key] ?? '') ?? unsorted
    group.keys.push(key)
  }
  return [...groups.values(), ...(unsorted.keys.length ? [unsorted] : [])]
}

/** An item got a new web address: its category follows it. */
export function renameWorkItem(
  doc: WorkCategoriesDoc,
  from: WorkItemKey,
  to: WorkItemKey,
  now: Date,
): WorkCategoriesDoc {
  if (from === to) return doc
  const by_item = { ...doc.by_item }
  let changed = false
  for (const [oldKey, newKey] of [
    [from, to],
    [hiddenKey(from), hiddenKey(to)],
  ]) {
    if (!Object.hasOwn(by_item, oldKey)) continue
    by_item[newKey] = by_item[oldKey]
    delete by_item[oldKey]
    changed = true
  }
  return changed ? touch({ ...doc, by_item }, now) : doc
}
