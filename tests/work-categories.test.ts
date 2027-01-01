import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addCategory,
  CategoryError,
  categoryNameProblem,
  deleteCategory,
  emptyWorkCategories,
  groupItems,
  hideWorkItems,
  isWorkItemHidden,
  MAX_ASSIGNMENTS,
  MAX_CATEGORIES,
  moveToCategory,
  normalizeCategoryName,
  readWorkCategories,
  renameCategory,
  renameWorkItem,
  restoreWorkItems,
  UNSORTED,
  workStacks,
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

test('only confirmed items are hidden, and Undo restores the original stacks', () => {
  const original = moveToCategory(base(), 'skill:notes', 'c1', now)
  const placements = [
    ['skill:notes', 'c1'],
    ['agent:loose', UNSORTED],
  ] as const
  const hidden = hideWorkItems(original, placements, now)
  assert.ok(readWorkCategories(hidden))
  assert.equal(hidden.by_item['skill:notes'], undefined)
  assert.equal(isWorkItemHidden(hidden, 'skill:notes'), true)
  const groups = groupItems(hidden, [
    { kind: 'skill', id: 'notes' },
    { kind: 'agent', id: 'loose' },
    { kind: 'skill', id: 'saved-later' },
  ])
  assert.deepEqual(
    groups.map(({ keys }) => keys),
    [[], ['skill:saved-later']],
  )
  assert.deepEqual(restoreWorkItems(hidden, placements, now), original)
  const shown = restoreWorkItems(hidden, [['skill:notes', UNSORTED]], now)
  assert.equal(shown.by_item['skill:notes'], undefined)
  assert.equal(isWorkItemHidden(shown, 'skill:notes'), false)
  assert.equal(isWorkItemHidden(shown, 'agent:loose'), true)
  assert.throws(
    () => hideWorkItems(original, [['skill:notes', UNSORTED]], now),
    (error) => error instanceof CategoryError && error.reason === 'changed',
  )
})

test('hiding works at 32 stacks and preserves an existing stack named Hidden', () => {
  const doc = {
    ...emptyWorkCategories(now),
    categories: Array.from({ length: MAX_CATEGORIES }, (_, n) => ({
      id: `c${n}`,
      name: n === 0 ? 'Hidden' : `Stack ${n}`,
    })),
  }
  const hidden = hideWorkItems(doc, [['skill:notes', UNSORTED]], now)
  assert.ok(readWorkCategories(hidden))
  assert.deepEqual(workStacks(hidden), doc.categories)
  assert.equal(categoryNameProblem(hidden, ' Hidden '), 'reserved')
  assert.equal(categoryNameProblem(hidden, 'Hidden', 'c0'), null)
  const deleted = deleteCategory(hidden, 'c0', now)
  assert.equal(isWorkItemHidden(deleted, 'skill:notes'), true)
  assert.ok(readWorkCategories(deleted))
})

test('a hidden item stays hidden when its address changes and when the first stack is added', () => {
  const hidden = hideWorkItems(
    emptyWorkCategories(now),
    [['skill:original', UNSORTED]],
    now,
  )
  assert.ok(readWorkCategories(hidden))
  assert.deepEqual(workStacks(hidden), [])
  const renamed = renameWorkItem(
    hidden,
    'skill:original',
    'skill:new-address',
    now,
  )
  assert.equal(isWorkItemHidden(renamed, 'skill:original'), false)
  assert.equal(isWorkItemHidden(renamed, 'skill:new-address'), true)
  const first = addCategory(renamed, 'Projects', now)
  assert.ok(readWorkCategories(first))
  assert.equal(first.categories.length, 1)
  assert.equal(isWorkItemHidden(first, 'skill:new-address'), true)
  const deleted = deleteCategory(first, first.categories[0].id, now)
  assert.equal(isWorkItemHidden(deleted, 'skill:new-address'), true)
  assert.ok(readWorkCategories(deleted))
  const shown = restoreWorkItems(
    deleted,
    [['skill:new-address', UNSORTED]],
    now,
  )
  assert.deepEqual(shown, emptyWorkCategories(now))
})

test('legacy connector addresses fit in a hidden marker without colliding', () => {
  const a = `skill:${'long-'.repeat(299)}first` as const
  const b = `skill:${'long-'.repeat(299)}notes` as const
  const hidden = hideWorkItems(
    base(),
    [
      [a, UNSORTED],
      [b, UNSORTED],
    ],
    now,
  )
  assert.ok(readWorkCategories(hidden))
  assert.ok(Object.keys(hidden.by_item).every((key) => key.length <= 1500))
  const renamed = renameWorkItem(hidden, a, 'skill:short-address', now)
  assert.equal(isWorkItemHidden(renamed, 'skill:short-address'), true)
  assert.equal(isWorkItemHidden(renamed, b), true)
  assert.equal(isWorkItemHidden(renamed, a), false)
})
