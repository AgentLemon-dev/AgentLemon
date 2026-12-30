import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { SEED_AGENTS } from '../src/data/seedAgents'
import {
  RESERVED_AGENT_IDS,
  RESERVED_COUNCIL_IDS,
  RESERVED_SKILL_IDS,
  isReservedId,
} from '../src/lib/reservedIds'

test('reserved ids match every built-in sample', () => {
  const skills = readdirSync('src/data/seedSkills', { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  const councils = readdirSync('src/data/seedCouncils')
    .filter((file) => file.endsWith('.json'))
    .map(
      (file) =>
        JSON.parse(readFileSync('src/data/seedCouncils/' + file, 'utf8')).id,
    )
    .sort()
  assert.deepEqual([...RESERVED_SKILL_IDS].sort(), skills)
  assert.deepEqual([...RESERVED_COUNCIL_IDS].sort(), councils)
  assert.deepEqual(
    [...RESERVED_AGENT_IDS].sort(),
    SEED_AGENTS.map((agent) => agent.id).sort(),
  )
  assert.ok(isReservedId('skill', 'meeting-notes-cleanup'))
  assert.ok(!isReservedId('skill', 'aidan-meeting-notes-cleanup'))
})

test('the reviewer, the connector and the site all check reserved ids', () => {
  for (const file of [
    'scripts/safetyReview.ts',
    'packages/connector/src/accountTools.ts',
    'src/components/skills/skillDraft.ts',
  ])
    assert.match(readFileSync(file, 'utf8'), /isReserved(Id|For)\(/, file)
})
