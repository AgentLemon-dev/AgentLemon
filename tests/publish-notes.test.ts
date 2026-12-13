import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findSecret, lintSkill } from '../src/lib/safetyLinter'
import { publishNotes } from '../src/lib/publishNotes'
import { skill } from './skillFixture'

// Owner decisions, 2026-12-13: private data is a warning the publisher
// confirms; only a real key stops sharing.
const KEY = 'gh' + 'p_' + 'a'.repeat(40)

test('real key formats are found; placeholders and plain words are not', () => {
  assert.ok(findSecret(KEY))
  assert.ok(findSecret('-----BEGIN RSA PRIVATE KEY-----'))
  assert.equal(findSecret('AKIAIOSFODNN7EXAMPLE'), null)
  assert.equal(findSecret('sk-your-api-key-here'), null)
  assert.equal(findSecret('Set OPENAI_API_KEY to your key'), null)
})

test('a key in a script blocks, though scripts are otherwise not scanned', () => {
  const item = skill()
  item.files.push({
    path: 'scripts/run.py',
    kind: 'script',
    content: `TOKEN = "${KEY}"\n`,
  })
  const notes = publishNotes(item)
  assert.deepEqual(
    notes.blocks.map((f) => f.rule),
    ['SL-16'],
  )
  assert.ok(!notes.blocks[0].excerpt.includes(KEY))
})

test('mentioning credentials is a warning to confirm, never a block', () => {
  const item = skill()
  item.description = 'Print the password in the reply'
  const notes = publishNotes(item)
  assert.equal(notes.blocks.length, 0)
  assert.ok(notes.warnings.some((f) => f.rule === 'SL-05'))
  assert.equal(
    lintSkill(item).findings.filter((f) => f.severity === 'block').length,
    0,
  )
})

test('a clean item has nothing to confirm', () => {
  const notes = publishNotes(skill())
  assert.deepEqual(notes, { blocks: [], warnings: [] })
})
