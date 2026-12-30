import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  findPulledNotices,
  loadDismissedPulled,
  saveDismissedPulled,
} from '../src/lib/pulledNotices'
import { hiddenKeys } from '../src/lib/pulledState'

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

test('a restored item shows again, and only its locked copy still alerts', () => {
  const held = {
    liked: ['skill:bad'],
    pinned: new Set<string>(),
    copies: [],
    back: new Set(['skill:bad']),
  }
  assert.deepEqual(find(held), [])
  const [copy] = find({
    ...held,
    copies: [{ source: 'skill:bad', name: 'Bad' }],
  })
  assert.equal(copy?.how, 'copy')
})

test('hidden until approved again or until a newer build', () => {
  const changed = '2026-01-01T12:00:00.000Z'
  const listed = new Set(['skill:bad'])
  const before = '2026-01-01T11:00:00.000Z'
  const live = (readAt: string) => ({
    skills: [{ id: 'bad' }],
    agents: [],
    readAt: Date.parse(readAt),
  })
  const hidden = (built: string, delta: ReturnType<typeof live> | null) =>
    hiddenKeys(listed, changed, built, delta as never).has('skill:bad')
  assert.equal(hidden(before, null), true)
  // A query sent before the take-down proves nothing.
  assert.equal(hidden(before, live('2026-01-01T11:59:00.000Z')), true)
  assert.equal(hidden(before, live('2026-01-01T12:01:00.000Z')), false)
  assert.equal(hidden('2026-01-01T12:10:00.000Z', null), false)
})

test('releasing everything forgets the dismissals', () => {
  const stored = new Map<string, string>()
  Object.assign(globalThis, {
    window: {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
      },
    },
  })
  saveDismissedPulled('me', new Set(['skill:bad']))
  loadDismissedPulled('me', new Set())
  assert.equal(loadDismissedPulled('me', new Set(['skill:bad'])).size, 0)
})
