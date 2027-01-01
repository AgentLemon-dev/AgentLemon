import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addCategory,
  CategoryError,
  categoryNameProblem,
  deleteCategory,
  emptyWorkCategories,
  groupItems,
  MAX_ASSIGNMENTS,
  MAX_CATEGORIES,
  moveToCategory,
  normalizeCategoryName,
  readWorkCategories,
  renameCategory,
  UNSORTED,
} from '../src/lib/workCategories'

const now = new Date('2026-12-13T12:00:00Z')
const base = () => ({
  ...emptyWorkCategories(now),
  categories: [{ id: 'c1', name: 'Marketing' }],
})

test('names are trimmed and checked', () => {
  assert.equal(normalizeCategoryName('  a \n  b  '), 'a b')
  const doc = addCategory(emptyWorkCategories(now), '  Marketing ', now)
  const { id } = doc.categories[0]
  assert.equal(doc.categories[0].name, 'Marketing')
  assert.equal(categoryNameProblem(doc, '   '), 'blank')
  assert.equal(categoryNameProblem(doc, 'x'.repeat(37)), 'too_long')
  assert.equal(categoryNameProblem(doc, 'UNSORTED'), 'reserved')
  assert.equal(categoryNameProblem(doc, ' marketing'), 'duplicate')
  assert.equal(categoryNameProblem(doc, 'Marketing', id), null)
  assert.equal(categoryNameProblem(doc, 'Product'), null)
})

test('category limit and ids that are never reused', () => {
  let doc = emptyWorkCategories(now)
  for (let n = 0; n < MAX_CATEGORIES; n++)
    doc = addCategory(doc, `Cat ${n}`, now)
  assert.throws(
    () => addCategory(doc, 'One more', now),
    (error) => error instanceof CategoryError && error.reason === 'limit',
  )
  const ids = doc.categories.map((c) => c.id)
  assert.equal(new Set(ids).size, MAX_CATEGORIES)
  const removed = doc.categories[2].id
  const after = deleteCategory(doc, removed, now)
  assert.ok(
    !addCategory(after, 'Replacement', now).categories.some(
      (c) => c.id === removed,
    ),
  )
  assert.ok(readWorkCategories(after))
})

test('rename keeps the id and the assignments', () => {
  let doc = moveToCategory(base(), 'agent:a1', 'c1', now)
  doc = renameCategory(doc, 'c1', 'Growth', now)
  assert.deepEqual(doc.categories, [{ id: 'c1', name: 'Growth' }])
  assert.equal(doc.by_item['agent:a1'], 'c1')
  assert.throws(() => renameCategory(doc, 'c9', 'X', now))
})

test('delete sends items back to Unsorted in one write', () => {
  let doc = addCategory(base(), 'Product', now)
  doc = moveToCategory(doc, 'agent:a1', 'c1', now)
  const product = doc.categories[1].id
  doc = moveToCategory(doc, 'skill:s1', product, now)
  doc = deleteCategory(doc, 'c1', now)
  assert.deepEqual(doc.by_item, { 'skill:s1': product })
  assert.ok(readWorkCategories(doc))
})

test('move, move to Unsorted, and the assignment cap', () => {
  let doc = moveToCategory(base(), 'agent:a1', 'c1', now)
  doc = moveToCategory(doc, 'agent:a1', UNSORTED, now)
  assert.deepEqual(doc.by_item, {})
  assert.throws(() => moveToCategory(doc, 'agent:a1', 'nope', now))
  const full = {
    ...base(),
    by_item: Object.fromEntries(
      Array.from({ length: MAX_ASSIGNMENTS }, (_, n) => [`agent:a${n}`, 'c1']),
    ),
  }
  assert.ok(readWorkCategories(full))
  assert.throws(() => moveToCategory(full, 'skill:new', 'c1', now))
  // Re-assigning an item that already has a place is allowed at the cap.
  const two = addCategory(full, 'Other', now)
  assert.ok(moveToCategory(two, 'agent:a1', two.categories[1].id, now))
})

test('the reader rejects malformed documents', () => {
  const good = moveToCategory(base(), 'agent:a1', 'c1', now)
  assert.deepEqual(readWorkCategories(good), good)
  const bad: unknown[] = [
    null,
    [],
    { ...good, schema_version: 2 },
    { ...good, extra: 1 },
    { ...good, by_item: { 'agent:a1': 'c9' } },
    { ...good, by_item: { 'thing:a1': 'c1' } },
    {
      ...good,
      categories: [
        { id: 'c1', name: 'A' },
        { id: 'c1', name: 'B' },
      ],
    },
    {
      ...good,
      categories: [
        { id: 'c1', name: 'A' },
        { id: 'c2', name: 'a' },
      ],
    },
    { ...good, categories: [{ id: 'c1', name: 'Unsorted' }] },
    { ...good, categories: [{ id: 'c1', name: ' padded ' }] },
    { ...good, categories: [{ id: 'c1', name: 'A', extra: 1 }] },
    { ...good, updated_at: 5 },
  ]
  for (const value of bad) assert.equal(readWorkCategories(value), null)
})

test('keys with dots and the same id across kinds stay separate', () => {
  let doc = moveToCategory(base(), 'agent:a.b', 'c1', now)
  doc = moveToCategory(doc, 'skill:a.b', 'c1', now)
  assert.ok(readWorkCategories(doc))
  const groups = groupItems(doc, [
    { kind: 'agent', id: 'a.b' },
    { kind: 'skill', id: 'a.b' },
    { kind: 'council', id: 'a.b' },
  ])
  assert.deepEqual(
    groups.map((g) => [g.id, g.keys.length]),
    [
      ['c1', 2],
      [UNSORTED, 1],
    ],
  )
})

test('groups count every owned item once and ignore stale mappings', () => {
  let doc = addCategory(base(), 'Empty', now)
  doc = moveToCategory(doc, 'agent:gone', 'c1', now)
  doc = moveToCategory(doc, 'agent:a1', 'c1', now)
  const items = [
    { kind: 'agent' as const, id: 'a1' },
    { kind: 'agent' as const, id: 'a1' },
    { kind: 'skill' as const, id: 's1' },
  ]
  const groups = groupItems(doc, items)
  assert.deepEqual(
    groups.map((g) => [g.id, g.keys]),
    [
      ['c1', ['agent:a1']],
      [doc.categories[1].id, []],
      [UNSORTED, ['skill:s1']],
    ],
  )
  assert.equal(
    groups.reduce((n, g) => n + g.keys.length, 0),
    2,
  )
  assert.deepEqual(groupItems(emptyWorkCategories(now), []), [])
})
