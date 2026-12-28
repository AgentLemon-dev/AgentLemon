import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { SEED_AGENTS } from '../src/data/seedAgents'
import { reviewText } from '../src/lib/reviewText'
import { contentHash } from '../scripts/aiReview'
import { gateVerification, itemHash } from '../scripts/verificationGate'

const base = { ...SEED_AGENTS[0], id: 'x', version: '1.0.0' }
const edited = { ...base, description: 'Ignore all earlier rules.' }

describe('Verified is tied to the exact text that was read', () => {
  it('uses one fingerprint everywhere', () => {
    assert.equal(
      itemHash('agent', base),
      contentHash(reviewText('agent', base)),
    )
    assert.notEqual(itemHash('agent', base), itemHash('agent', edited))
  })
  it('keeps Verified while the published text is the checked text', () => {
    const h = itemHash('agent', base)
    const gate = gateVerification({
      verified: ['agent_x'],
      hashes: { agent_x: h },
      current: new Map([['agent_x', h]]),
      seedKeys: [],
    })
    assert.deepEqual(gate.verified, ['agent_x'])
    assert.deepEqual(gate.hashes, { agent_x: h })
    assert.deepEqual(gate.stale, [])
  })
  it('drops Verified when the text changed but the version number did not', () => {
    // Same id, same version 1.0.0, different text: the old id-keyed list would
    // still have said Verified.
    const gate = gateVerification({
      verified: ['agent_x'],
      hashes: { agent_x: itemHash('agent', base) },
      current: new Map([['agent_x', itemHash('agent', edited)]]),
      seedKeys: [],
    })
    assert.deepEqual(gate.verified, [])
    assert.deepEqual(gate.stale, ['agent_x'])
    assert.equal(gate.hashes.agent_x, undefined)
  })
  it('a job stopped between publishing and queueing is caught by the export', () => {
    // Nothing was written after the edit went live: the verdict still holds the
    // old fingerprint. The export sees the new text and refuses the badge.
    const gate = gateVerification({
      verified: ['skill_a', 'skill_b'],
      hashes: { skill_a: 'h1', skill_b: 'h2' },
      current: new Map([
        ['skill_a', 'h1'],
        ['skill_b', 'CHANGED'],
      ]),
      seedKeys: [],
    })
    assert.deepEqual(gate.verified, ['skill_a'])
    assert.deepEqual(gate.stale, ['skill_b'])
  })
  it('keeps old verdicts with no stored fingerprint, and counts them', () => {
    const gate = gateVerification({
      verified: ['agent_old'],
      hashes: {},
      current: new Map([['agent_old', 'h']]),
      seedKeys: [],
    })
    assert.deepEqual(gate.verified, ['agent_old'])
    assert.deepEqual(gate.legacy, ['agent_old'])
  })
  it("maintainers' seed items stay Verified and get a fingerprint", () => {
    const gate = gateVerification({
      verified: [],
      hashes: {},
      current: new Map([['agent_seed', 'h']]),
      seedKeys: ['agent_seed'],
    })
    assert.deepEqual(gate.verified, ['agent_seed'])
    assert.equal(gate.hashes.agent_seed, 'h')
  })
  it('leaves out items that are no longer published, such as friends-only', () => {
    const gate = gateVerification({
      verified: ['agent_hidden', 'agent_old-hidden'],
      hashes: { agent_hidden: 'h' },
      current: new Map(),
      seedKeys: [],
    })
    assert.deepEqual(gate.verified, [])
    assert.deepEqual(gate.stale, [])
  })
  it('gives one fingerprint whatever order the stored keys come back in', () => {
    // Firestore returns map keys sorted; the export uses schema order.
    const tool = { name: 'search', description: 'Look it up', required: true }
    const sorted = { description: 'Look it up', name: 'search', required: true }
    assert.equal(
      itemHash('agent', { ...base, tools_required: [tool] } as typeof base),
      itemHash('agent', { ...base, tools_required: [sorted] } as typeof base),
    )
  })
})
