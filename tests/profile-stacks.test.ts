import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  categoryShare,
  isCategoryShare,
  parsePublicStacks,
} from '../src/lib/profileStacks'

test('a category share keeps the existing app and color fields and identifies first reviews', () => {
  const share = categoryShare(
    { id: 'c1', name: 'Projects' },
    ['skill:live', 'agent:waiting'],
    new Set(['agent:waiting', 'skill:other']),
  )
  assert.equal(isCategoryShare(share.id), true)
  assert.equal(isCategoryShare('claude'), false)
  assert.equal(share.app, 'other')
  assert.equal(share.color, 'teal')
  assert.deepEqual(share.items, ['agent:waiting', 'skill:live'])
  assert.deepEqual(share.pending, ['agent:waiting'])
  assert.deepEqual(parsePublicStacks({ stacks: [share] }), [share])
})

test('a stored document is read leniently: bad stacks and keys drop out', () => {
  const good = { id: 'c', name: 'Claude', app: 'claude', color: 'teal' }
  const parsed = parsePublicStacks({
    stacks: [
      { ...good, items: ['skill:x', 'nonsense', 5] },
      { ...good, name: '', items: [] },
      { ...good, app: 'nope', items: [] },
      null,
    ],
  })
  assert.equal(parsed.length, 1)
  assert.deepEqual(parsed[0].items, ['skill:x'])
  assert.deepEqual(parsePublicStacks(undefined), [])
})
