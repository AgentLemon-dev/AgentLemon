import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  commentsFromDocs,
  countOrNull,
  LIVE_COMMENTS_SHOWN,
  forgetComment,
  mergeComments,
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

describe('mergeComments', () => {
  const c = (id: string, at: string) => ({
    id,
    author_handle: 'a',
    body: id,
    created_at: at,
  })
  it('waits for the live read', () => {
    assert.equal(mergeComments([c('s', '2026-01-01')], null, false), null)
  })
  it('uses only the live list when it is complete', () => {
    const out = mergeComments(
      [c('s', '2026-01-01')],
      [c('l', '2026-02-01')],
      false,
    )
    assert.deepEqual(
      out?.map((x) => x.id),
      ['l'],
    )
  })
  it('puts older static comments before a full live list, without repeats', () => {
    const out = mergeComments(
      [c('old', '2026-01-01'), c('dup', '2026-02-01'), c('new', '2026-03-01')],
      [c('dup', '2026-02-01'), c('l', '2026-02-05')],
      true,
    )
    assert.deepEqual(
      out?.map((x) => x.id),
      ['old', 'dup', 'l'],
    )
  })
})

describe('a comment deleted in this tab', () => {
  it('does not come back from the static file', () => {
    const c = (id: string, at: string) => ({
      id,
      author_handle: 'a',
      body: id,
      created_at: at,
    })
    forgetComment('mine')
    const out = mergeComments(
      [c('mine', '2026-01-01'), c('other', '2026-01-02')],
      [c('l', '2026-02-01')],
      true,
    )
    assert.deepEqual(
      out?.map((x) => x.id),
      ['other', 'l'],
    )
  })
})

describe('comment authors', () => {
  it('keeps the author id on live comments so blocks match by id', () => {
    const [comment] = commentsFromDocs([
      {
        id: 'c1',
        data: {
          deleted: false,
          body: 'Hi',
          author_handle: 'sam',
          author_uid: 'uid-sam',
          created_at: '2026-12-28T00:00:00.000Z',
        },
      },
    ])
    assert.equal(comment?.author_uid, 'uid-sam')
  })
})
