import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  liveCouncilEntries,
  newerCouncils,
} from '../src/lib/liveCouncilEntries'

const author = { uid: 'o', name: 'Owner', handle: 'owner', verified: false }
const members = ['one', 'two'].map((id) => ({
  kind: 'agent' as const,
  id,
  version: '1.0.0',
  author: { uid: 'someone' },
}))
const record = (patch: Record<string, unknown> = {}) => ({
  council_schema_version: 1,
  id: 'team',
  version: '1.0.0',
  name: 'Team',
  description: 'Two agents that work together.',
  author,
  tags: ['test'],
  members: members.map(({ id, version }, i) => ({
    ref: { kind: 'agent', id, version },
    role: 'Helper',
    order: i + 1,
  })),
  instructions: 'Run stage one, then stage two.',
  stats: { updated_at: '2026-12-31T21:13:00.000Z' },
  visibility: 'public',
  owner_uid: 'o',
  review_status: 'approved',
  ...patch,
})
const entries = (data: unknown, published = members) =>
  liveCouncilEntries([{ id: 'team', data }], published)

test('an approved public council is listed without its instructions', () => {
  const [entry] = entries(record())
  assert.equal(entry.id, 'team')
  assert.equal(entry.member_count, 2)
  assert.ok(entry.instructions_bytes > 0)
  assert.ok(!('instructions' in entry) && !('owner_uid' in entry))
})

test('pending, private and mismatched records are left out', () => {
  for (const patch of [
    { review_status: 'pending' },
    { visibility: 'private' },
    { owner_uid: 'other' },
    { id: 'another' },
  ])
    assert.deepEqual(entries(record(patch)), [])
})

test('a council with a member the public files lack is left out', () => {
  assert.deepEqual(entries(record(), members.slice(1)), [])
  const older = members.map((m) => ({ ...m, version: '0.9.0' }))
  assert.deepEqual(entries(record(), older), [])
})

test('only text the site does not have yet counts as newer', () => {
  const [entry] = entries(record())
  assert.deepEqual(newerCouncils([entry], [entry]), [])
  assert.deepEqual(newerCouncils([entry], []), ['team'])
  assert.deepEqual(newerCouncils([entry], [{ ...entry, version: '0.9.0' }]), [
    'team',
  ])
})
