import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wipeProfileRecords } from '../src/lib/profileWipe'

test('the privacy setting is removed last', async () => {
  const removed: string[] = []
  await wipeProfileRecords(async (name) => {
    removed.push(name)
    return true
  })
  assert.equal(removed.at(-1), 'account_privacy')
})

test('it stays while something it protects could not be removed', async () => {
  const tried: string[] = []
  await wipeProfileRecords(async (name) => {
    tried.push(name)
    return name !== 'profile_about'
  })
  assert.ok(tried.includes('profile_stacks'))
  assert.ok(!tried.includes('account_privacy'))
})
