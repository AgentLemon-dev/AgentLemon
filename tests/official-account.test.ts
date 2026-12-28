import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { UsernameForm } from '../src/components/profile/UsernameForm'
import {
  RESERVED_AGENT_IDS,
  RESERVED_COUNCIL_IDS,
  RESERVED_SKILL_IDS,
  addressInUse,
  claimsPublicAddress,
  isReservedFor,
} from '../src/lib/reservedIds'
import {
  SAMPLE_ADDRESS_EDIT,
  checkDraft,
  emptySkillDraft,
  type SkillDraft,
} from '../src/components/skills/skillDraft'
import type { SkillFile } from '../src/types/skill'

const OFFICIAL = 'uid-official'
const SAMPLE = RESERVED_SKILL_IDS[0]
const SKILL_MD = `---\nname: Sample skill\ndescription: Does a thing when asked.\n---\n\nDo the thing.\n`
const files: SkillFile[] = [
  { path: 'SKILL.md', kind: 'instructions', content: SKILL_MD },
]
const me = { uid: OFFICIAL, name: 'AgentLemon', handle: 'agentlemon' }

function draft(over: Partial<SkillDraft> = {}): SkillDraft {
  return {
    ...emptySkillDraft(),
    id: SAMPLE,
    idTouched: true,
    visibility: 'public',
    files,
    tags: 'forms',
    ...over,
  }
}

test('a sample address is reserved for everyone except the official account', () => {
  assert.equal(isReservedFor('skill', SAMPLE, 'someone-else', OFFICIAL), true)
  assert.equal(isReservedFor('skill', SAMPLE, OFFICIAL, OFFICIAL), false)
  // No setting: today's behaviour, even for a uid that looks official.
  assert.equal(isReservedFor('skill', SAMPLE, OFFICIAL, null), true)
  assert.equal(isReservedFor('skill', SAMPLE, OFFICIAL, ''), true)
  assert.equal(isReservedFor('skill', 'not-a-sample', 'x', OFFICIAL), false)
})

test('the official account does not treat its own addresses as taken', () => {
  for (const [kind, id] of [
    ['agent', RESERVED_AGENT_IDS[0]],
    ['skill', RESERVED_SKILL_IDS[0]],
    ['council', RESERVED_COUNCIL_IDS[0]],
  ] as const) {
    assert.equal(addressInUse(kind, id, null), true)
    assert.equal(addressInUse(kind, id, null, true), false)
  }
})

test('saving a public edit on its own address is not a move for the official owner', () => {
  for (const kind of ['agent', 'skill', 'council'] as const) {
    const id = {
      agent: RESERVED_AGENT_IDS[0],
      skill: RESERVED_SKILL_IDS[0],
      council: RESERVED_COUNCIL_IDS[0],
    }[kind]
    const live = { id, visibility: 'public', owner_uid: OFFICIAL }
    // Today (no setting) and for another person: the sample address is a move.
    assert.equal(claimsPublicAddress(kind, live, true, null), true)
    assert.equal(claimsPublicAddress(kind, live, true, 'other'), true)
    // The official owner keeps the address.
    assert.equal(claimsPublicAddress(kind, live, true, OFFICIAL), false)
    // A private item of the official account still claims one when shared.
    const priv = { ...live, visibility: 'private' }
    assert.equal(claimsPublicAddress(kind, priv, true, OFFICIAL), true)
    // Staying private never claims.
    assert.equal(claimsPublicAddress(kind, live, false, null), false)
  }
})

test('the skill form lets the official owner share on a sample address', () => {
  const base = checkDraft(draft({ visibility: 'private' }), me).manifest
  const live = {
    ...base,
    id: SAMPLE,
    visibility: 'public',
    owner_uid: OFFICIAL,
    review_status: 'approved',
    version: '1.0.0',
  } as never
  const other = checkDraft(draft({ version: '1.0.1' }), me, { live })
  assert.ok(other.problems.some((p) => p.message === SAMPLE_ADDRESS_EDIT))
  const official = checkDraft(draft({ version: '1.0.1' }), me, {
    live,
    official: true,
  })
  assert.ok(!official.problems.some((p) => p.message === SAMPLE_ADDRESS_EDIT))
})

test('firestore.rules lists exactly the sample addresses in reservedIds.ts', async () => {
  const { readFileSync } = await import('node:fs')
  const rules = readFileSync('firestore.rules', 'utf8')
  for (const [name, list] of [
    ['reservedAgentId', RESERVED_AGENT_IDS],
    ['reservedSkillId', RESERVED_SKILL_IDS],
    ['reservedCouncilId', RESERVED_COUNCIL_IDS],
  ] as const) {
    const body = new RegExp(
      `function ${name}\\(id\\) \\{\\s*return id in \\[([^\\]]*)\\]`,
    ).exec(rules)?.[1]
    assert.ok(body, name)
    const ids = [...body.matchAll(/'([^']+)'/g)].map((m) => m[1])
    assert.deepEqual([...ids].sort(), [...list].sort(), name)
  }
})

// The rules let the official account rename itself, but the site could not give
// the reserved name back, so the field is locked once it holds it.
test('the username field is locked for the account holding "agentlemon"', () => {
  const field = (handle: string) =>
    renderToStaticMarkup(
      createElement(UsernameForm, {
        uid: OFFICIAL,
        profile: { handle, display_name: 'AgentLemon' },
        suggestedName: '',
        avatarUrl: null,
        onSaved: () => {},
      }),
    ).match(/<input[^>]*autoComplete="username"[^>]*>/i)![0]
  assert.match(field('agentlemon'), /readonly/i)
  assert.doesNotMatch(field('someone-else'), /readonly/i)
})
