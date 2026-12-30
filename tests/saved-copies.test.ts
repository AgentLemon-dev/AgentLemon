import assert from 'node:assert/strict'
import test from 'node:test'
import {
  addCopies,
  emptyCopies,
  findCopyUpdates,
  markSeenCopies,
  readSavedCopies,
  type CopyKey,
  type SavedCopy,
} from '../src/lib/savedCopies'
import { lockedCopies, readPulled } from '../src/lib/pulled'

const now = new Date('2026-12-29T12:00:00Z')
const copy = (source: CopyKey, extra: Partial<SavedCopy> = {}): SavedCopy => ({
  source,
  version: '1.0.0',
  name: 'Original',
  author: 'sam',
  follow: true,
  saved_at: now.toISOString(),
  ...extra,
})
const doc = addCopies(
  emptyCopies(now),
  {
    'skill:a-copy': copy('skill:a'),
    'council:c-copy': copy('council:c'),
    'skill:m-copy': copy('skill:m', { council: 'council:c-copy' }),
  },
  now,
)
const current = (versions: Record<string, string>) =>
  new Map(
    Object.entries(versions).map(([key, version]) => [
      key as CopyKey,
      { version },
    ]),
  )

test('the stored record reads back and odd shapes do not', () => {
  assert.ok(readSavedCopies(doc))
  assert.equal(readSavedCopies({ ...doc, extra: 1 }), null)
  assert.equal(
    readSavedCopies({
      ...doc,
      copies: { 'skill:a-copy': { ...copy('skill:a'), surprise: true } },
    }),
    null,
  )
})

test('a newer original is reported once, and Keep mine quiets it', () => {
  const found = findCopyUpdates(doc, current({ 'skill:a': '1.1.0' }))
  assert.equal(found.length, 1)
  assert.equal(found[0].key, 'skill:a-copy')
  const kept = markSeenCopies(doc, new Map([['skill:a-copy', '1.1.0']]), now)
  assert.deepEqual(findCopyUpdates(kept, current({ 'skill:a': '1.1.0' })), [])
  assert.equal(findCopyUpdates(kept, current({ 'skill:a': '1.2.0' })).length, 1)
})

test('after Save both the old copy stays quiet', () => {
  const both = markSeenCopies(
    doc,
    new Map([['skill:a-copy', '1.1.0']]),
    now,
    false,
  )
  assert.deepEqual(findCopyUpdates(both, current({ 'skill:a': '2.0.0' })), [])
})

test('a member change and a council change make one council notice', () => {
  const found = findCopyUpdates(
    doc,
    current({ 'skill:m': '1.0.1', 'council:c': '1.0.1' }),
  )
  assert.equal(found.length, 1)
  assert.equal(found[0].key, 'council:c-copy')
  assert.equal(found[0].parts.length, 2)
})

test('an original that is gone says nothing', () => {
  assert.deepEqual(findCopyUpdates(doc, current({})), [])
})

test('a pulled original locks its copy and any council that runs it', () => {
  const locked = lockedCopies(doc, readPulled({ keys: ['skill:m', 7] }))
  assert.deepEqual([...locked].sort(), ['council:c-copy', 'skill:m-copy'])
})
