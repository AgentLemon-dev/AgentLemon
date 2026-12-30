import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findPulledNotices } from '../src/lib/pulledNotices'

const none = { liked: [], pinned: new Set<string>(), copies: [] }
const find = (
  held: Parameters<typeof findPulledNotices>[1],
  dismissed = new Set<string>(),
) =>
  findPulledNotices(
    new Set(['skill:bad', 'agent:other']),
    held,
    new Map([['skill:bad', 'Bad skill']]),
    dismissed,
  )

test('only items this person holds raise a notice', () => {
  assert.deepEqual(find(none), [])
  assert.deepEqual(find({ ...none, liked: ['skill:bad', 'skill:fine'] }), [
    {
      key: 'skill:bad',
      kind: 'skill',
      id: 'bad',
      name: 'Bad skill',
      how: 'liked',
    },
  ])
})

test('a saved copy wins over a like, and keeps its saved name', () => {
  const [notice] = find({
    liked: ['agent:other'],
    pinned: new Set(['agent:other']),
    copies: [{ source: 'agent:other', name: 'Other' }],
  })
  assert.equal(notice?.how, 'copy')
  assert.equal(notice?.name, 'Other')
})

test('a removed name falls back to the id, and dismissed stays quiet', () => {
  const held = { ...none, pinned: new Set(['agent:other']) }
  assert.equal(find(held)[0]?.name, 'other')
  assert.deepEqual(find(held, new Set(['agent:other'])), [])
})
