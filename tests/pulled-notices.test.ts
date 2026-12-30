import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  findPulledNotices,
  loadDismissedPulled,
  saveDismissedPulled,
} from '../src/lib/pulledNotices'
import { restoredKeys } from '../src/lib/pulledState'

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

test('an item is back only when its own record says public', async () => {
  const looked: string[] = []
  const back = await restoredKeys(
    new Set(['skill:fixed', 'skill:down', 'skill:unread', 'skill:gone']),
    new Set(['skill:fixed', 'skill:down', 'skill:unread', 'skill:other']),
    async (key) => {
      looked.push(key)
      if (key === 'skill:unread') throw new Error('denied')
      return key === 'skill:fixed'
    },
  )
  assert.deepEqual([...back], ['skill:fixed'])
  // Only listed items the catalog holds cost a read.
  assert.deepEqual(looked.sort(), ['skill:down', 'skill:fixed', 'skill:unread'])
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
