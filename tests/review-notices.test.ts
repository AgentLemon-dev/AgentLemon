import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { findReviewNotices, type ReviewedItem } from '../src/lib/reviewNotices'

const now = new Date('2026-12-13T12:00:00Z')
const item = (over: Partial<ReviewedItem>): ReviewedItem => ({
  kind: 'skill',
  id: 'a',
  name: 'A',
  version: '1.0.0',
  visibility: 'public',
  review_status: 'approved',
  updated_at: '2026-12-12T12:00:00Z',
  ...over,
})

describe('findReviewNotices', () => {
  it('shows a recent approval and a recent rejection', () => {
    const list = findReviewNotices(
      [item({}), item({ id: 'b', review_status: 'rejected' })],
      new Set(),
      now,
    )
    assert.deepEqual(
      list.map((n) => n.outcome),
      ['published', 'rejected'],
    )
  })
  it('skips pending, private, old and dismissed items', () => {
    const list = findReviewNotices(
      [
        item({ id: 'p', review_status: 'pending' }),
        item({ id: 'q', visibility: 'private' }),
        item({ id: 'o', updated_at: '2026-11-01T00:00:00Z' }),
        item({ id: 'd' }),
      ],
      new Set(['skill:d@1.0.0:published']),
      now,
    )
    assert.deepEqual(list, [])
  })
  it('follows the verdict: verified, unverified, then pending', () => {
    const outcomes = (verdict: ReviewedItem['verdict']) =>
      findReviewNotices([item({ verdict })], new Set(), now).map(
        (n) => n.outcome,
      )
    assert.deepEqual(outcomes('verified'), ['verified'])
    assert.deepEqual(outcomes('unverified'), ['unverified'])
    assert.deepEqual(outcomes(null), ['published'])
    assert.deepEqual(outcomes(undefined), ['published'])
  })
  it('shows the verdict even after the publish notice was dismissed', () => {
    const seen = new Set(['skill:a@1.0.0:published'])
    const list = findReviewNotices([item({ verdict: 'verified' })], seen, now)
    assert.equal(list.length, 1)
  })
  it('a taken-down item is rejected whatever the verdict says', () => {
    const list = findReviewNotices(
      [item({ review_status: 'rejected', verdict: 'unverified' })],
      new Set(),
      now,
    )
    assert.deepEqual(
      list.map((n) => n.outcome),
      ['rejected'],
    )
  })
  it('shows again when the version changes', () => {
    const seen = new Set(['skill:a@1.0.0:published'])
    const list = findReviewNotices([item({ version: '1.1.0' })], seen, now)
    assert.equal(list.length, 1)
  })
})
