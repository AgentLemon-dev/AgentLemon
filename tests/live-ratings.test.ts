import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  commentsFromDocs,
  countOrNull,
  LIVE_COMMENTS_SHOWN,
} from '../src/lib/liveRatings'

const doc = (id: string, data: Record<string, unknown>) => ({ id, data })

describe('commentsFromDocs', () => {
  it('lists oldest first and drops deleted comments', () => {
    const out = commentsFromDocs([
      doc('c3', { deleted: false, body: 'third', author_handle: 'a' }),
      doc('c2', { deleted: true, body: '' }),
      doc('c1', { deleted: false, body: 'first', author_handle: 'b' }),
    ])
    assert.deepEqual(
      out.map((c) => c.id),
      ['c1', 'c3'],
    )
    assert.equal(out[0].author_handle, 'b')
  })

  it('skips documents that are not plainly live', () => {
    const out = commentsFromDocs([
      doc('x', { body: 'no deleted flag' }),
      doc('y', { deleted: false, body: '' }),
    ])
    assert.equal(out.length, 0)
  })

  it('keeps at most the newest 50', () => {
    const docs = Array.from({ length: 60 }, (_, i) =>
      doc(`c${i}`, { deleted: false, body: `n${i}` }),
    )
    const out = commentsFromDocs(docs)
    assert.equal(out.length, LIVE_COMMENTS_SHOWN)
    assert.equal(out.at(-1)?.id, 'c0')
  })
})

describe('countOrNull', () => {
  it('accepts whole counts and rejects everything else', () => {
    assert.equal(countOrNull(4), 4)
    assert.equal(countOrNull(0), 0)
    assert.equal(countOrNull(-1), null)
    assert.equal(countOrNull('3'), null)
    assert.equal(countOrNull(undefined), null)
    assert.equal(countOrNull(NaN), null)
  })
})
