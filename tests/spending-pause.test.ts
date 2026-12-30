import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { isPaused } from '../scripts/spendingPause'

test('only a real true pauses', () => {
  assert.equal(isPaused(undefined), false)
  assert.equal(isPaused({}), false)
  assert.equal(isPaused({ paused: false }), false)
  assert.equal(isPaused({ paused: 'true' }), false)
  assert.equal(isPaused({ paused: 1 }), false)
  assert.equal(isPaused({ paused: true }), true)
})

test('the rules keep config documents closed to browsers', () => {
  const rules = readFileSync('firestore.rules', 'utf8')
  assert.match(
    rules,
    /match \/config\/\{configId\} \{ allow read, write: if false; \}/,
  )
})

test('the safety review workflow gates the AI steps and not the catalog rebuild', () => {
  const yml = readFileSync('.github/workflows/safety-review.yml', 'utf8')
  const gate = "steps.pause.outputs.paused != 'true'"
  for (const name of ['Review waiting items', 'Screen public stack names'])
    assert.match(
      yml.slice(yml.indexOf(`name: ${name}`)).split('\n      - name')[0],
      new RegExp(gate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    )
  const watch = readFileSync('.github/workflows/safety-watch.yml', 'utf8')
  assert.ok(!watch.includes('paused'))
})
