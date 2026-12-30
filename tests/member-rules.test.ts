import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  companyLimits,
  keepCompanyLimitsFor,
  setCompanyLimits,
} from '../src/lib/companyLimits'
import { COMPANY_OFF_TEXT, MEMBER_FEATURES } from '../src/lib/memberRules'
import { choicesFor } from '../src/lib/privateAccount'
import { describeServiceError } from '../src/lib/studioErrors'

test('the site and the rules know the same features, and the rules enforce each one', async () => {
  const rules = await readFile('firestore.rules', 'utf8')
  const ids = MEMBER_FEATURES.map(({ id }) => id)
  const listed = /memberFeatures\(\) \{\s+return \[([^\]]+)\]/.exec(rules)![1]
  assert.deepEqual(
    [...listed.matchAll(/'(\w+)'/g)].map((match) => match[1]).sort(),
    [...ids].sort(),
  )
  const checks = [...rules.matchAll(/companyAllows\(\[([^\]]*)/g)]
    .map((match) => match[1])
    .join()
  // Public pages are open to anyone, and friends arrives as the visibility.
  for (const id of ids.filter((id) => id !== 'browse' && id !== 'friends'))
    assert.ok(checks.includes(`'${id}'`), `${id} is not enforced`)
})

test('company limits belong to one person and change what the site offers', () => {
  const denied = { code: 'permission-denied' }
  assert.notEqual(describeServiceError(denied, 'save'), COMPANY_OFF_TEXT)
  setCompanyLimits('mel', ['public'])
  assert.equal(describeServiceError(denied, 'save'), COMPANY_OFF_TEXT)
  assert.notEqual(describeServiceError(denied, 'delete'), COMPANY_OFF_TEXT)
  const choices = ['private', 'friends', 'public'].map((value) => ({
    value,
    line: value,
  }))
  assert.deepEqual(
    choicesFor(choices, false, companyLimits()).map(({ disabled }) => disabled),
    [false, false, true],
  )
  keepCompanyLimitsFor('mel')
  assert.deepEqual(companyLimits(), ['public'])
  keepCompanyLimitsFor('someone-else')
  assert.deepEqual(companyLimits(), [])
})
