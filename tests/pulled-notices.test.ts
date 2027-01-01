import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  dismissRestoredPulled,
  findPulledNotices,
  listRestoredPulled,
  loadDismissedPulled,
  loadPulledHistory,
  reconcilePulledHistory,
  saveDismissedPulled,
  savePulledHistory,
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

test('a shown removal can restore once, even after its removal notice was dismissed', () => {
  const stored = new Map<string, string>()
  Object.assign(globalThis, {
    window: {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
      },
    },
  })
  const warning = find({ ...none, liked: ['skill:bad'] })[0]!
  saveDismissedPulled('me', new Set(['skill:bad']))
  let history = reconcilePulledHistory(
    {},
    new Set(['skill:bad']),
    [warning],
    new Map(),
    'removed',
  )
  savePulledHistory('me', history)
  history = reconcilePulledHistory(
    loadPulledHistory('me'),
    new Set(),
    [],
    new Map([['skill:bad', 'use']]),
    'restored',
  )
  savePulledHistory('me', history)
  assert.equal(listRestoredPulled(history)[0]?.how, 'use')
  dismissRestoredPulled('me', 'skill:bad')
  assert.deepEqual(listRestoredPulled(loadPulledHistory('me')), [])

  const nextWarning = find({ ...none, liked: ['skill:bad'] })[0]!
  history = reconcilePulledHistory(
    loadPulledHistory('me'),
    new Set(['skill:bad']),
    [nextWarning],
    new Map(),
    'removed-again',
  )
  history = reconcilePulledHistory(
    history,
    new Set(),
    [],
    new Map([['skill:bad', 'use']]),
    'restored-again',
  )
  assert.equal(listRestoredPulled(history)[0]?.at, 'restored-again')
})

test('restoration waits for the list to release the item and for public access', () => {
  const warning = find({ ...none, liked: ['skill:bad'] })[0]!
  const removed = reconcilePulledHistory(
    {},
    new Set(['skill:bad']),
    [warning],
    new Map(),
    'removed',
  )
  assert.equal(
    listRestoredPulled(
      reconcilePulledHistory(
        removed,
        new Set(['skill:bad']),
        [],
        new Map([['skill:bad', 'use']]),
        'still-locked',
      ),
    ).length,
    0,
  )
  assert.deepEqual(
    reconcilePulledHistory(
      removed,
      new Set(),
      [],
      new Map([['skill:bad', null]]),
      'not-public',
    ),
    {},
  )
  assert.equal(
    reconcilePulledHistory(removed, new Set(), [], new Map(), 'read-failed')[
      'skill:bad'
    ]?.state,
    'removed',
  )
  assert.equal(
    reconcilePulledHistory(
      removed,
      new Set(),
      [],
      new Map([['skill:bad', 'copy']]),
      'copy-unlocked',
    )['skill:bad']?.restoredHow,
    'copy',
  )
})

test('a failed removed-list read never advances warning history', () => {
  const warning = find({ ...none, pinned: new Set(['skill:bad']) })[0]!
  const history = reconcilePulledHistory(
    {},
    new Set(['skill:bad']),
    [warning],
    new Map(),
    'removed',
  )
  assert.deepEqual(
    reconcilePulledHistory(
      history,
      new Set(),
      [],
      new Map([['skill:bad', 'use']]),
      'failed-read',
      false,
    ),
    history,
  )
})

test('removal history belongs to each account in the shared browser', () => {
  const stored = new Map<string, string>()
  Object.assign(globalThis, {
    window: {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
      },
    },
  })
  const warning = find({ ...none, liked: ['skill:bad'] })[0]!
  const history = reconcilePulledHistory(
    {},
    new Set(['skill:bad']),
    [warning],
    new Map(),
    'removed',
  )
  savePulledHistory('account-a', history)
  assert.equal(loadPulledHistory('account-a')['skill:bad']?.state, 'removed')
  assert.deepEqual(loadPulledHistory('account-b'), {})
})

test('blocked browser storage cannot invent a restore warning', () => {
  Object.assign(globalThis, {
    window: {
      localStorage: {
        getItem: () => {
          throw new Error('blocked')
        },
        setItem: () => {
          throw new Error('blocked')
        },
      },
    },
  })
  assert.deepEqual(loadPulledHistory('me'), {})
  savePulledHistory('me', {
    'skill:bad': {
      kind: 'skill',
      id: 'bad',
      name: 'Bad skill',
      how: 'liked',
      state: 'removed',
    },
  })
  assert.deepEqual(listRestoredPulled(loadPulledHistory('me')), [])
})

test('a removed item keeps its name after the catalog drops it', () => {
  const seen = (name: string) =>
    reconcilePulledHistory(
      {},
      new Set(['skill:bad']),
      [{ key: 'skill:bad', kind: 'skill', id: 'bad', name, how: 'liked' }],
      new Map(),
      'removed',
    )
  const later = reconcilePulledHistory(
    seen('Bad skill'),
    new Set(['skill:bad']),
    [{ key: 'skill:bad', kind: 'skill', id: 'bad', name: 'bad', how: 'liked' }],
    new Map(),
    'later',
  )
  assert.equal(later['skill:bad']?.name, 'Bad skill')
})
