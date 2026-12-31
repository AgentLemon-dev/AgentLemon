import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  LIVE_WINDOW_MS,
  liveSince,
  newerThanStatic,
  liveUntil,
  mergeLive,
  skillIndexEntry,
} from '../src/lib/liveMerge'
import { validateSkillManifest } from '../src/lib/skillSchema'
import { liveSkillManifests } from '../src/lib/liveRecords'
import { liveVersion, rememberLiveVersions } from '../src/lib/liveVersions'
import { SKILL_MD, skill } from './skillFixture'

const item = (id: string, uid: string, tag = 'x') => ({
  id,
  author: { uid },
  tag,
})
const record = (over: Record<string, unknown> = {}) => ({
  ...skill(),
  owner_uid: 'u1',
  review_status: 'approved',
  ...over,
})

describe('liveSince', () => {
  it('looks back a fixed window from the build time', () => {
    const built = '2026-12-28T12:00:00.000Z'
    assert.equal(
      Date.parse(liveSince(built)!),
      Date.parse(built) - LIVE_WINDOW_MS,
    )
  })
  it('does nothing when the build time is unknown or broken', () => {
    assert.equal(liveSince(undefined), null)
    assert.equal(liveSince(''), null)
    assert.equal(liveSince('not a date'), null)
  })
})

describe('mergeLive', () => {
  it('adds a new item and replaces an edited one', () => {
    const base = [item('a', 'u1', 'old'), item('b', 'u2')]
    const out = mergeLive(base, [item('a', 'u1', 'new'), item('c', 'u3')])
    assert.deepEqual(out.map((i) => i.id).sort(), ['a', 'b', 'c'])
    assert.equal(out.find((i) => i.id === 'a')?.tag, 'new')
  })
  it('never removes or shortens the static list', () => {
    const base = [item('a', 'u1'), item('b', 'u2')]
    assert.deepEqual(mergeLive(base, []), base)
    assert.deepEqual(mergeLive(base, undefined), base)
    assert.equal(mergeLive(base, [item('z', 'u9')]).length, 3)
  })
  it('keeps the catalog owner when another author claims the id', () => {
    const out = mergeLive(
      [item('a', 'official', 'seed')],
      [item('a', 'x', 'bad')],
    )
    assert.equal(out.length, 1)
    assert.equal(out[0].tag, 'seed')
  })
})

describe('liveSkillManifests', () => {
  it('accepts an approved public record and drops storage fields', () => {
    const [out] = liveSkillManifests([{ id: 'pdf-forms', data: record() }])
    assert.equal(out.id, 'pdf-forms')
    assert.equal('owner_uid' in out, false)
    assert.equal('review_status' in out, false)
  })
  it('leaves out anything the export would leave out', () => {
    const cases = [
      { id: 'pdf-forms', data: record({ review_status: 'pending' }) },
      { id: 'pdf-forms', data: record({ review_status: 'rejected' }) },
      { id: 'pdf-forms', data: record({ visibility: 'friends' }) },
      { id: 'pdf-forms', data: record({ visibility: 'private' }) },
      { id: 'other-id', data: record() },
      { id: 'pdf-forms', data: record({ owner_uid: 'someone-else' }) },
      { id: 'pdf-forms', data: { nonsense: true } },
      {
        id: 'pdf-forms',
        data: record({
          files: [
            {
              path: 'SKILL.md',
              kind: 'instructions',
              content: `${SKILL_MD}
-----BEGIN PRIVATE KEY-----
`,
            },
          ],
        }),
      },
    ]
    for (const c of cases)
      assert.equal(
        liveSkillManifests([c]).length,
        0,
        JSON.stringify(c).slice(0, 80),
      )
  })
})

describe('live versions and index lines', () => {
  it('remembers only the latest fetch', () => {
    rememberLiveVersions([skill()])
    assert.equal(liveVersion('pdf-forms', '1.0.0')?.id, 'pdf-forms')
    rememberLiveVersions([])
    assert.equal(liveVersion('pdf-forms', '1.0.0'), undefined)
  })
  it('lists files without their text', () => {
    const entry = skillIndexEntry(skill())
    assert.deepEqual(
      entry.files.map((f) => f.path),
      ['SKILL.md', 'references/fields.md'],
    )
    assert.ok(entry.files.every((f) => 'bytes' in f && !('content' in f)))
  })
  // Save hands the entry back with its file text to a strict writer, which
  // refuses any field the manifest does not have.
  it('can be saved once its file text is back', () => {
    const source = skill({
      stats: { updated_at: '2026-12-31T00:00:00.000Z', thumbs_up: 3 },
    })
    const [live] = liveSkillManifests([
      { id: source.id, data: record({ stats: source.stats }) },
    ])
    const saved = validateSkillManifest({
      ...skillIndexEntry(live),
      files: live.files,
    })
    assert.deepEqual(saved.issues, [])
    assert.equal(skillIndexEntry(live).stats.thumbs_up, 3)
  })
})

describe('liveUntil', () => {
  it('allows five minutes of clock difference and no more', () => {
    const now = Date.parse('2026-12-28T12:00:00Z')
    assert.equal(liveUntil(now), '2026-12-28T12:05:00.000Z')
    assert.ok('2099-01-01T00:00:00Z' > liveUntil(now))
  })
})

describe('newerThanStatic', () => {
  it('lists new items and items at another version, not unchanged ones', () => {
    const base = [
      { id: 'same', version: '1.0.0' },
      { id: 'edited', version: '1.0.0' },
    ]
    const live = [
      { id: 'same', version: '1.0.0' },
      { id: 'edited', version: '1.0.1' },
      { id: 'fresh', version: '1.0.0' },
    ]
    assert.deepEqual(newerThanStatic(live, base), ['edited', 'fresh'])
  })
  it('catches new text under the same version number', () => {
    const base = [
      { id: 'a', version: '1.0.0', description: 'safe', tags: ['x'] },
    ]
    const same = [
      {
        id: 'a',
        version: '1.0.0',
        description: 'safe',
        tags: ['x'],
        stats: { thumbs_up: 9 },
      },
    ]
    const edited = [
      { id: 'a', version: '1.0.0', description: 'harmful', tags: ['x'] },
    ]
    assert.deepEqual(newerThanStatic(same, base), [])
    assert.deepEqual(newerThanStatic(edited, base), ['a'])
  })
  it('catches a changed file size under the same version', () => {
    const file = (bytes: number) => [
      { path: 'SKILL.md', kind: 'instructions', bytes },
    ]
    assert.deepEqual(
      newerThanStatic(
        [{ id: 'a', version: '1', files: file(20) }],
        [{ id: 'a', version: '1', files: file(10) }],
      ),
      ['a'],
    )
  })
})
