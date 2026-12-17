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

test('Make my version places the copy and never pins the public original (2026-12-17)', async () => {
  const { readFile } = await import('node:fs/promises')
  const menu = await readFile(
    'src/components/detail/ItemSaveActions.tsx',
    'utf8',
  )
  assert.ok(!menu.includes('addPin'), 'no pin of the public original')
  assert.ok(menu.includes('copyItem(next, key, stack.id, now)'))
  assert.ok(menu.includes('moveToCategory('))
  assert.ok(menu.includes("'Make my version'"))
  for (const file of [
    'src/components/detail/ItemSaveActions.tsx',
    'src/pages/CouncilPage.tsx',
    'src/pages/CouncilMemberPage.tsx',
  ]) {
    const text = await readFile(file, 'utf8')
    assert.ok(!/>\s*Save( council| to My items)?\s*</.test(text), file)
    assert.ok(!text.includes('Private copy saved'), file)
  }
  const tips = await readFile('src/components/detail/SaveExplainer.tsx', 'utf8')
  assert.ok(tips.includes('the author’s later updates won’t change it'))
  assert.ok(tips.includes('your bookmark gets it and the bell tells you'))
})
