import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyStacksDoc, itemKey, renameItem } from '../src/lib/stacks'
import {
  addCategory,
  emptyWorkCategories,
  moveToCategory,
  renameWorkItem,
  workItemKey,
} from '../src/lib/workCategories'
import type { StacksDoc } from '../src/types/stack'

test('a moved skill keeps its stack places and its category', () => {
  const at = '2026-12-17T00:00:00.000Z'
  const empty = emptyStacksDoc(at)
  const doc: StacksDoc = {
    ...empty,
    placements: {
      [itemKey('skill', 'notes-ab12')]: {
        stacks: [],
        placed_by: 'user',
        updated_at: at,
      },
    },
  }
  const moved = renameItem(
    doc,
    itemKey('skill', 'notes-ab12'),
    itemKey('skill', 'notes'),
    at,
  )
  assert.deepEqual(Object.keys(moved.placements), [itemKey('skill', 'notes')])
  assert.equal(
    renameItem(doc, itemKey('skill', 'other'), itemKey('skill', 'x'), at),
    doc,
  )

  const now = new Date(at)
  let cats = addCategory(emptyWorkCategories(now), 'Work', now)
  const id = cats.categories[0].id
  cats = moveToCategory(cats, workItemKey('skill', 'notes-ab12'), id, now)
  const after = renameWorkItem(
    cats,
    workItemKey('skill', 'notes-ab12'),
    workItemKey('skill', 'notes'),
    now,
  )
  assert.deepEqual(after.by_item, { [workItemKey('skill', 'notes')]: id })
})

test('agents and councils get the same free-address rules as skills', async () => {
  const { freeItemId, addressStatus, hiddenItemId, RESERVED_AGENT_IDS } =
    await import('../src/lib/reservedIds')
  const sample = RESERVED_AGENT_IDS[0]
  assert.equal(freeItemId('agent', sample, { handle: 'kim' }), `${sample}-kim`)
  assert.equal(
    freeItemId('council', 'team', {
      taken: new Set(['team', 'team-kim']),
      handle: 'kim',
    }),
    'team-2',
  )
  assert.deepEqual(addressStatus('agent', 'invoice-checker', null), {
    state: 'free',
    id: 'invoice-checker',
  })
  assert.equal(addressStatus('agent', sample, null).state, 'moved')
  assert.equal(addressStatus('agent', 'x', sample).state, 'taken')
  assert.match(hiddenItemId('agent', 'a'.repeat(80), 'ab12'), /^a{55}-ab12$/)
})
