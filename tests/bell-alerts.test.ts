import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  findSavedUpdates,
  followRequestAlerts,
  markSeen,
  readSeen,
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

test('bad stored data reads as empty', () => {
  assert.deepEqual(readSeen('nope'), {})
  assert.deepEqual(readSeen('[1]'), {})
  assert.deepEqual(readSeen('{"a":"1.0.0","b":3}'), { a: '1.0.0' })
})

test('follow requests become keyed alerts', () => {
  assert.deepEqual(followRequestAlerts(['u1']), [
    { kind: 'follow-request', key: 'follow:u1', uid: 'u1' },
  ])
})
