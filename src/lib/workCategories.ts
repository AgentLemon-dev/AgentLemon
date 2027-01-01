/**
 * Work categories for the Stacks page (README section 4, 2026-12-13).
 *
 * `users/{uid}/private/work_categories` is owner-only. It groups the user's
 * own items by the work they belong to (Marketing, Product). It is separate
 * from AI coverage: it never touches stacks, rules, placements or the
 * connector, and it never appears in public views, exports or caches.
 *
 * One optional primary category per item key (`kind:id`, no version). An item
 * with no mapping, or a mapping to an unknown category, is Unsorted.
 */

export const WORK_CATEGORIES_SCHEMA_VERSION = 1
export const MAX_CATEGORIES = 32
export const MAX_CATEGORY_NAME = 36
export const MAX_ASSIGNMENTS = 600
export const UNSORTED = 'unsorted'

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
  /** Item key to category id. */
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

export class CategoryError extends Error {
  constructor(readonly reason: NameProblem | 'limit' | 'missing') {
    super(reason)
  }
}

export function addCategory(
  doc: WorkCategoriesDoc,
  rawName: string,
  now: Date,
): WorkCategoriesDoc {
  const problem = categoryNameProblem(doc, rawName)
  if (problem) throw new CategoryError(problem)
  if (doc.categories.length >= MAX_CATEGORIES) throw new CategoryError('limit')
  return touch(
    {
      ...doc,
      categories: [
        ...doc.categories,
        { id: newCategoryId(doc), name: normalizeCategoryName(rawName) },
      ],
    },
    now,
  )
}

export function renameCategory(
  doc: WorkCategoriesDoc,
  id: string,
  rawName: string,
  now: Date,
): WorkCategoriesDoc {
  if (!doc.categories.some((category) => category.id === id))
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
  if (!doc.categories.some((category) => category.id === id))
    throw new CategoryError('missing')
  const by_item: Record<string, string> = {}
  for (const [key, value] of Object.entries(doc.by_item))
    if (value !== id) by_item[key] = value
  return touch(
    {
      ...doc,
      categories: doc.categories.filter((category) => category.id !== id),
      by_item,
    },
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
  if (target === UNSORTED) delete by_item[key]
  else {
    if (!doc.categories.some((category) => category.id === target))
      throw new CategoryError('missing')
    if (!(key in by_item) && Object.keys(by_item).length >= MAX_ASSIGNMENTS)
      throw new CategoryError('limit')
    by_item[key] = target
  }
  return touch({ ...doc, by_item }, now)
}

export interface CategoryGroup {
  /** A category id, or `UNSORTED`. */
  id: string
  name: string
  keys: WorkItemKey[]
}

/**
 * Group the user's own items. Every item appears in exactly one group, so the
 * counts add up to the library total. Mappings for items that no longer exist,
 * and unknown category ids, are ignored. Empty categories are listed; Unsorted
 * is listed only when it holds something.
 */
export function groupItems(
  doc: WorkCategoriesDoc,
  items: readonly { kind: WorkItemKind; id: string }[],
): CategoryGroup[] {
  const groups = new Map<string, CategoryGroup>(
    doc.categories.map((category) => [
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
    if (seen.has(key)) continue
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
  if (!(from in doc.by_item) || from === to) return doc
  const by_item = { ...doc.by_item }
  by_item[to] = by_item[from]
  delete by_item[from]
  return touch({ ...doc, by_item }, now)
}
