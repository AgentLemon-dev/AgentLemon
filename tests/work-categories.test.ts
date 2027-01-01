import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addCategory,
  addWaitingItem,
  CategoryError,
  categoryNameProblem,
  claimWaitingItem,
  deleteCategory,
  emptyWorkCategories,
  groupItems,
  hideWaitingItems,
  hideWorkItems,
  isWorkItemHidden,
  markWaitingSeenPublic,
  MAX_ASSIGNMENTS,
  MAX_CATEGORIES,
  moveToCategory,
  moveWaitingItem,
  normalizeCategoryName,
  readWorkCategories,
  removeWaitingItem,
  renameCategory,
  renameWorkItem,
  restoreWaitingItems,
  restoreWorkItems,
  UNSORTED,
  waitingItems,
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

test('waiting markers stay valid, are ignored by groupItems, and support move/hide/delete/claim', () => {
  let doc = addWaitingItem(base(), 'skill:pending-a', 'c1', false, now)
  doc = addWaitingItem(doc, 'agent:pending-b', UNSORTED, true, now)
  assert.ok(readWorkCategories(doc))
  // Older readers ignore waiting markers because they are not in owned items.
  assert.deepEqual(groupItems(doc, []), [
    { id: 'c1', name: 'Marketing', keys: [] },
  ])
  assert.deepEqual(
    waitingItems(doc).map((w) => [w.key, w.category, w.seenPublic, w.hidden]),
    [
      ['skill:pending-a', 'c1', false, false],
      ['agent:pending-b', UNSORTED, true, false],
    ],
  )

  // Upgrading never-seen-public -> seen-public preserves category.
  doc = markWaitingSeenPublic(doc, 'skill:pending-a', now)
  const upgraded = waitingItems(doc).find((w) => w.key === 'skill:pending-a')!
  assert.equal(upgraded.seenPublic, true)
  assert.equal(upgraded.category, 'c1')

  // Moving to No stack and hiding/restoring works.
  doc = moveWaitingItem(doc, 'skill:pending-a', UNSORTED, now)
  assert.equal(
    waitingItems(doc).find((w) => w.key === 'skill:pending-a')?.category,
    UNSORTED,
  )
  doc = hideWaitingItems(doc, ['skill:pending-a'], now)
  assert.equal(
    waitingItems(doc).find((w) => w.key === 'skill:pending-a')?.hidden,
    true,
  )
  doc = restoreWaitingItems(doc, [['skill:pending-a', 'c1']], now)
  assert.equal(
    waitingItems(doc).find((w) => w.key === 'skill:pending-a')?.hidden,
    false,
  )
  assert.equal(
    waitingItems(doc).find((w) => w.key === 'skill:pending-a')?.category,
    'c1',
  )

  // Deleting a category moves its waiting items to No stack (UNSORTED).
  doc = deleteCategory(doc, 'c1', now)
  assert.ok(readWorkCategories(doc))
  assert.deepEqual(
    waitingItems(doc)
      .map((w) => [w.key, w.category])
      .sort((a, b) => a[0].localeCompare(b[0])),
    [
      ['agent:pending-b', UNSORTED],
      ['skill:pending-a', UNSORTED],
    ],
  )

  // Claiming removes atomically so a second caller gets null.
  const firstClaim = claimWaitingItem(doc, 'skill:pending-a', now)
  assert.equal(firstClaim.claimed?.key, 'skill:pending-a')
  const secondClaim = claimWaitingItem(firstClaim.doc, 'skill:pending-a', now)
  assert.equal(secondClaim.claimed, null)

  // Removing clears the remaining waiting marker and reserved category.
  const cleared = removeWaitingItem(firstClaim.doc, 'agent:pending-b', now)
  assert.deepEqual(waitingItems(cleared), [])
  assert.deepEqual(cleared.categories, [])
})

test('long legacy addresses pack and unpack losslessly in waiting markers', () => {
  const longKey = `skill:${'long-'.repeat(299)}end` as const
  const doc = addWaitingItem(
    emptyWorkCategories(now),
    longKey,
    UNSORTED,
    false,
    now,
  )
  assert.ok(readWorkCategories(doc))
  assert.ok(Object.keys(doc.by_item).every((k) => k.length <= 1500))
  const [entry] = waitingItems(doc)
  assert.equal(entry.key, longKey)
  assert.equal(entry.category, UNSORTED)
})

test('Cause B: the same item can wait in two stacks independently', () => {
  let doc = addCategory(base(), 'Product', now)
  const c2 = doc.categories[1].id
  doc = addWaitingItem(doc, 'skill:same-one', 'c1', false, now)
  doc = addWaitingItem(doc, 'skill:same-one', c2, false, now)
  assert.ok(readWorkCategories(doc))
  const entries = waitingItems(doc).filter((w) => w.key === 'skill:same-one')
  assert.equal(entries.length, 2)
  assert.deepEqual(entries.map((e) => e.category).sort(), ['c1', c2].sort())
})

test('two waiting copies of the same item settle, fail, remove, move, and hide independently', () => {
  let doc = addCategory(base(), 'Product', now)
  doc = addCategory(doc, 'Ops', now)
  const c2 = doc.categories[1].id
  const c3 = doc.categories[2].id
  doc = addWaitingItem(doc, 'skill:shared', 'c1', false, now)
  doc = addWaitingItem(doc, 'skill:shared', c2, false, now)
  const [first, second] = waitingItems(doc)
  assert.notEqual(first.markerKey, second.markerKey)

  // Moving the first to c3 leaves the second in c2.
  doc = moveWaitingItem(doc, first.markerKey, c3, now)
  let list = waitingItems(doc)
  assert.equal(list.length, 2)
  assert.equal(list.find((w) => w.markerKey === first.markerKey)?.category, c3)
  assert.equal(list.find((w) => w.markerKey === second.markerKey)?.category, c2)

  // Hiding the first leaves the second visible in c2; restoring puts first in c1.
  doc = hideWaitingItems(doc, [first.markerKey], now)
  list = waitingItems(doc)
  assert.equal(
    list.find((w) => w.markerKey === first.markerKey),
    undefined,
  )
  const hiddenFirst = list.find((w) => w.hidden && w.key === 'skill:shared')!
  assert.ok(hiddenFirst)
  assert.equal(
    list.find((w) => w.markerKey === second.markerKey)?.hidden,
    false,
  )
  assert.equal(list.find((w) => w.markerKey === second.markerKey)?.category, c2)
  doc = restoreWaitingItems(doc, [[hiddenFirst.markerKey, 'c1']], now)
  list = waitingItems(doc)
  assert.equal(list.filter((w) => !w.hidden).length, 2)

  // Removing one leaves the other untouched.
  const firstEntry = list.find((w) => w.category === 'c1')!
  const afterRemove = removeWaitingItem(doc, firstEntry.markerKey, now)
  assert.equal(waitingItems(afterRemove).length, 1)
  assert.equal(waitingItems(afterRemove)[0].markerKey, second.markerKey)

  // Claiming both independently (passing): each stack gets its own claim.
  const claim1 = claimWaitingItem(doc, firstEntry.markerKey, now)
  assert.equal(claim1.claimed?.category, 'c1')
  assert.equal(waitingItems(claim1.doc).length, 1)
  const claim2 = claimWaitingItem(claim1.doc, second.markerKey, now)
  assert.equal(claim2.claimed?.category, c2)
  assert.deepEqual(waitingItems(claim2.doc), [])

  // Failing: claiming each removes it without touching the other.
  const fail1 = claimWaitingItem(doc, second.markerKey, now)
  assert.equal(fail1.claimed?.category, c2)
  assert.equal(waitingItems(fail1.doc).length, 1)
  assert.equal(waitingItems(fail1.doc)[0].category, 'c1')
})

test('an old #312 marker works beside a new tagged marker', () => {
  let doc = addCategory(base(), 'Product', now)
  const c2 = doc.categories[1].id
  // Seed a legacy #312 marker directly.
  doc = {
    ...doc,
    by_item: {
      ...doc.by_item,
      'skill:Wait0.same-one': 'c1',
    },
  }
  doc = addWaitingItem(doc, 'skill:same-one', c2, false, now)
  assert.ok(readWorkCategories(doc))
  const list = waitingItems(doc)
  assert.equal(list.length, 2)
  const legacy = list.find((w) => w.markerKey === 'skill:Wait0.same-one')!
  const modern = list.find((w) => w.markerKey !== 'skill:Wait0.same-one')!
  assert.equal(legacy.category, 'c1')
  assert.equal(modern.category, c2)

  // Upgrading legacy to seenPublic preserves the other marker.
  doc = markWaitingSeenPublic(doc, legacy.markerKey, now)
  const afterUpgrade = waitingItems(doc)
  assert.equal(afterUpgrade.length, 2)
  assert.equal(
    afterUpgrade.find((w) => w.markerKey === 'skill:Wait1.same-one')
      ?.seenPublic,
    true,
  )
  assert.equal(
    afterUpgrade.find((w) => w.markerKey === modern.markerKey)?.seenPublic,
    false,
  )

  // Claiming legacy leaves modern waiting.
  const claimed = claimWaitingItem(doc, 'skill:Wait1.same-one', now)
  assert.equal(claimed.claimed?.category, 'c1')
  assert.deepEqual(
    waitingItems(claimed.doc).map((w) => w.markerKey),
    [modern.markerKey],
  )
})

test('a waiting copy keeps one ref through every change', () => {
  const now = new Date('2027-01-01T00:00:00.000Z')
  const base = addCategory(emptyWorkCategories(now), 'Exam prep', now)
  const stack = base.categories[0].id
  const added = addWaitingItem(base, 'skill:slow', stack, false, now)
  const { ref, tag } = waitingItems(added)[0]
  const states = [
    markWaitingSeenPublic(added, ref, now),
    moveWaitingItem(added, ref, UNSORTED, now),
    hideWaitingItems(added, [ref], now),
  ]
  for (const doc of states) assert.equal(waitingItems(doc)[0].ref, ref)
  // Undo passes the ref it saw before the hide changed the stored key.
  const undone = restoreWaitingItems(states[2], [[ref, stack]], now)
  assert.equal(waitingItems(undone)[0].hidden, false)
  assert.equal(waitingItems(undone)[0].category, stack)
  // A failed copy goes back as itself, so it is not tried again at once.
  const claimed = claimWaitingItem(added, ref, now).doc
  const back = addWaitingItem(
    claimed,
    'skill:slow',
    stack,
    true,
    now,
    false,
    tag ?? null,
  )
  assert.equal(waitingItems(back)[0].ref, ref)
})
