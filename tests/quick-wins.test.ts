import { test } from 'node:test'
import assert from 'node:assert/strict'
import { suggestHandle } from '../src/lib/autoHandle'
import { ownerScopedId, titleFromSlug } from '../src/lib/itemTitle'
import { validHandle } from '../src/services/profiles'

test('a made-up username is 3 letters of the email and 4 digits', () => {
  assert.equal(
    suggestHandle('dana.tester@example.com', () => 0.4827),
    'dan4827',
  )
  assert.equal(
    suggestHandle('Sam@example.com', () => 0.0005),
    'sam0005',
  )
})

test('a made-up username never shows the whole email and is always valid', () => {
  for (const email of ['a1@x.com', '12345@x.com', '', null, 'zé@x.com']) {
    const handle = suggestHandle(email, () => 0.123)
    assert.ok(validHandle(handle), `${String(email)} -> ${handle}`)
  }
  assert.equal(
    suggestHandle('a1@x.com', () => 0.5),
    'user5000',
  )
})

test('skill titles read as words and keep acronyms', () => {
  assert.equal(titleFromSlug('marketing-plan'), 'Marketing Plan')
  assert.equal(titleFromSlug('dcf-model-for-seo'), 'DCF Model For SEO')
})

test('every item shows its owner in its id', () => {
  assert.equal(
    ownerScopedId('dan4827', 'marketing-plan'),
    '@dan4827/marketing-plan',
  )
  assert.equal(ownerScopedId('agentforge', 'x'), '@agentlemon/x')
  assert.equal(ownerScopedId(undefined, 'x'), 'x')
})
