import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  createVerificationSource,
  statusOf,
  withVerification,
} from '../packages/mcp-server/src/verification'

const file = { v: ['skill_ok', 'agent_ok'], u: ['skill_bad', 'council_bad'] }
const load = async () => file
const result = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
})
const read = (r: { content: { text: string }[] }) =>
  JSON.parse(r.content[0].text)

describe('verification status for connector results', () => {
  it('maps absent to pending, verified list to verified, unverified list to unverified', () => {
    assert.equal(statusOf(file, 'skill', 'ok'), 'verified')
    assert.equal(statusOf(file, 'skill', 'bad'), 'unverified')
    assert.equal(statusOf(file, 'skill', 'new'), 'pending_verification')
  })
  it('marks search candidates and a single get_skill result', async () => {
    const found = read(
      await withVerification(
        'search_skills',
        result({ candidates: [{ id: 'ok' }, { id: 'bad' }, { id: 'new' }] }),
        load,
      ),
    )
    assert.deepEqual(
      found.candidates.map((c: { verification: string }) => c.verification),
      ['verified', 'unverified', 'pending_verification'],
    )
    assert.match(found.candidates[1].verification_note, /did not pass/)
    const one = read(
      await withVerification(
        'get_skill',
        result({ ref: 'skill:bad@1.0.0' }),
        load,
      ),
    )
    assert.equal(one.verification, 'unverified')
  })
  it('marks agents by tool and councils by ref', async () => {
    const agent = read(
      await withVerification(
        'switch_agent',
        result({ agent: { id: 'ok' } }),
        load,
      ),
    )
    assert.equal(agent.verification, 'verified')
    const council = read(
      await withVerification(
        'get_council',
        result({ ref: 'council:bad@1.0.0' }),
        load,
      ),
    )
    assert.equal(council.verification, 'unverified')
  })
  it('leaves results alone when the file is missing, the tool is unknown or it failed', async () => {
    const plain = result({ candidates: [{ id: 'ok' }] })
    assert.equal(
      await withVerification('search_skills', plain, async () => null),
      plain,
    )
    assert.equal(await withVerification('get_item', plain, load), plain)
    const failed = { ...plain, isError: true }
    assert.equal(await withVerification('search_skills', failed, load), failed)
  })
  it('reads the file once and keeps a failed read for about a minute', async () => {
    let calls = 0
    let time = 0
    const source = createVerificationSource(
      async () => {
        calls++
        return calls === 1
          ? new Response('nope', { status: 503 })
          : new Response(JSON.stringify(file))
      },
      'https://example.test/verification.json',
      () => time,
    )
    assert.equal(await source(), null)
    assert.equal(await source(), null)
    assert.equal(calls, 1)
    time = 61_000
    assert.deepEqual(await source(), file)
    time = 100_000
    await source()
    assert.equal(calls, 2)
  })
})
