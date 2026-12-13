import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  findSavedUpdates,
  followRequestAlerts,
  markSeen,
  emptyBellSeen,
  findNewFollowers,
  newestFirst,
  readBellSeen,
  stampFirstSeen,
} from '../src/lib/bellAlerts'

const current = new Map([
  ['skill:a', { version: '1.2.0', name: 'A' }],
  ['agent:b', { version: '2.0.0', name: 'B' }],
])

test('the first check records versions and raises nothing', () => {
  const result = findSavedUpdates(['skill:a', 'agent:b'], current, {})
  assert.deepEqual(result.alerts, [])
  assert.deepEqual(result.seen, { 'skill:a': '1.2.0', 'agent:b': '2.0.0' })
})

test('a newer public version raises one alert until it is marked seen', () => {
  const first = findSavedUpdates(['skill:a'], current, { 'skill:a': '1.0.0' })
  assert.equal(first.alerts.length, 1)
  assert.equal(first.alerts[0].to, '1.2.0')
  const again = findSavedUpdates(['skill:a'], current, first.seen)
  assert.equal(again.alerts.length, 1)
  const dismissed = markSeen(first.seen, first.alerts[0])
  assert.equal(
    findSavedUpdates(['skill:a'], current, dismissed).alerts.length,
    0,
  )
})

test('private, council and removed items are ignored', () => {
  const result = findSavedUpdates(['council:c', 'skill:gone'], current, {
    'skill:gone': '1.0.0',
  })
  assert.deepEqual(result.alerts, [])
})

test('a pinned item is left to the pin alert', () => {
  const result = findSavedUpdates(
    ['skill:a'],
    current,
    { 'skill:a': '1.0.0' },
    new Set(['skill:a']),
  )
  assert.deepEqual(result.alerts, [])
})

test('the bell record round-trips and refuses bad data', () => {
  const doc = emptyBellSeen(new Date('2026-12-13T00:00:00Z'))
  assert.deepEqual(readBellSeen(JSON.parse(JSON.stringify(doc))), doc)
  assert.equal(readBellSeen({ ...doc, extra: 1 }), null)
  assert.equal(readBellSeen({ ...doc, saved: [] }), null)
  assert.equal(readBellSeen({ ...doc, saved: { a: 3 } }), null)
  assert.equal(readBellSeen('nope'), null)
})

test('first-seen times stick and gone alerts are dropped', () => {
  const t1 = new Date('2026-12-13T01:00:00Z')
  const t2 = new Date('2026-12-13T02:00:00Z')
  const first = stampFirstSeen({}, ['skill:a@1.2.0'], t1)
  const later = stampFirstSeen(
    first.first,
    ['skill:a@1.2.0', 'agent:b@2.0.0'],
    t2,
  )
  assert.equal(later.at['skill:a@1.2.0'], t1.toISOString())
  assert.equal(later.at['agent:b@2.0.0'], t2.toISOString())
  assert.deepEqual(Object.keys(stampFirstSeen(later.first, [], t2).first), [])
})

test('the bell lists newest first', () => {
  const list = newestFirst([
    { at: '2026-12-13T01:00:00Z', n: 1 },
    { at: '2026-12-13T03:00:00Z', n: 2 },
    { at: '2026-12-13T02:00:00Z', n: 3 },
  ])
  assert.deepEqual(
    list.map((x) => x.n),
    [2, 3, 1],
  )
})

test('follow requests become keyed alerts', () => {
  assert.deepEqual(followRequestAlerts([{ uid: 'u1', at: 'T' }]), [
    { kind: 'follow-request', at: 'T', key: 'follow:u1', uid: 'u1' },
  ])
})

test('new followers: first visit takes today as seen, later ones alert', () => {
  const people = [
    { uid: 'c', at: '2026-12-13T03:00:00Z' },
    { uid: 'b', at: '2026-12-13T02:00:00Z' },
    { uid: 'a', at: '2026-12-13T01:00:00Z' },
  ]
  const first = findNewFollowers(people, undefined)
  assert.equal(first.alert, null)
  assert.equal(first.mark, '2026-12-13T03:00:00Z')
  const later = findNewFollowers(people, '2026-12-13T01:30:00Z')
  assert.equal(later.alert?.total, 2)
  assert.deepEqual(later.alert?.uids, ['c', 'b'])
  assert.equal(later.alert?.at, '2026-12-13T03:00:00Z')
  assert.equal(findNewFollowers(people, '2026-12-13T03:00:00Z').alert, null)
  assert.equal(findNewFollowers([], undefined).alert, null)
})
