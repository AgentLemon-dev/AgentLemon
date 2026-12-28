import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanPagePath } from '../src/lib/bugReportPage'

test('cleanPagePath keeps same-site paths', () => {
  assert.equal(cleanPagePath('/skills'), '/skills')
  assert.equal(cleanPagePath(' /agents/sql-helper '), '/agents/sql-helper')
})

test('cleanPagePath drops anything else', () => {
  assert.equal(cleanPagePath(null), '')
  assert.equal(cleanPagePath(''), '')
  assert.equal(cleanPagePath('skills'), '')
  assert.equal(cleanPagePath('//evil.example'), '')
  assert.equal(cleanPagePath('https://evil.example'), '')
  assert.equal(cleanPagePath('/a\nb'), '')
})
