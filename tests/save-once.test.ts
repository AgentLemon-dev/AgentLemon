// Save remembers earlier saves (README section 4, 2026-12-30).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { copiesOf, type CopyKey, type SavedCopy } from '../src/lib/savedCopies'

const copy = (source: CopyKey, extra: Partial<SavedCopy> = {}): SavedCopy => ({
  source,
  version: '1.0.0',
  name: 'Original',
  author: 'sam',
  follow: true,
  saved_at: '2026-12-30T12:00:00.000Z',
  ...extra,
})

test('an earlier save of the same original is found, whatever its id', () => {
  const copies = {
    'skill:plan-copy-1': copy('skill:plan'),
    'agent:plan-copy-2': copy('agent:plan'),
    'skill:other': copy('skill:other-original'),
  }
  assert.deepEqual(copiesOf(copies, 'skill', 'plan'), ['plan-copy-1'])
  assert.deepEqual(copiesOf(copies, 'agent', 'plan'), ['plan-copy-2'])
  assert.deepEqual(copiesOf(copies, 'council', 'plan'), [])
})

test('after Save both, the copy that gets notices comes first', () => {
  const copies = {
    'skill:old': copy('skill:plan', {
      follow: false,
      saved_at: '2026-12-30T14:00:00.000Z',
    }),
    'skill:first': copy('skill:plan'),
    'skill:newest': copy('skill:plan', {
      saved_at: '2026-12-30T13:00:00.000Z',
    }),
  }
  assert.deepEqual(copiesOf(copies, 'skill', 'plan'), [
    'newest',
    'first',
    'old',
  ])
})

test('a member of a saved council is not a save of that item alone', () => {
  const copies = {
    'skill:member': copy('skill:plan', { council: 'council:c-copy' }),
  }
  assert.deepEqual(copiesOf(copies, 'skill', 'plan'), [])
})

test('both Save buttons go through saveOnce, and Save both does not', () => {
  for (const path of [
    'src/components/detail/ItemSaveActions.tsx',
    'src/pages/CouncilMemberPage.tsx',
  ])
    assert.match(readFileSync(path, 'utf8'), /saveOnce\(/)
  const service = readFileSync('src/services/saveCopy.ts', 'utf8')
  const both = service.slice(service.indexOf('export async function saveBoth'))
  assert.ok(both.length > 100 && !both.includes('saveOnce'))
})
