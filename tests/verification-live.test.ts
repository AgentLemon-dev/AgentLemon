import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { markPending, verificationOf } from '../src/lib/verification'

describe('Verified badge on live text', () => {
  const file = { v: ['skill_edited', 'skill_plain'], u: [] }
  it('keeps Verified for text the review file covers', () => {
    assert.equal(verificationOf(file, 'skill', 'plain'), 'verified')
  })
  it('shows Pending for an edit newer than the review file', () => {
    markPending('skill', ['edited'])
    assert.equal(verificationOf(file, 'skill', 'edited'), 'pending')
    assert.equal(verificationOf(file, 'skill', 'plain'), 'verified')
  })
})
