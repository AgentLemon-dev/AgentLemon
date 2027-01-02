import assert from 'node:assert/strict'
import test from 'node:test'
import {
  dailyLimitMessage,
  PICTURES_A_DAY,
  sentToday,
} from '../src/lib/pictureFormat'
import { readFile } from 'node:fs/promises'

test('the daily count starts over at midnight UTC, like the rules', () => {
  const late = Date.parse('2027-01-01T23:59:00Z')
  assert.equal(sentToday(7, late, late + 30_000), 7)
  assert.equal(sentToday(7, late, late + 120_000), 0)
})

test('the limit shown is the limit enforced', async () => {
  const rules = await readFile('firestore.rules', 'utf8')
  assert.match(rules, new RegExp(`d\\.count <= ${PICTURES_A_DAY}\\b`))
  assert.match(dailyLimitMessage(), /limit of 10 picture uploads/)
})
