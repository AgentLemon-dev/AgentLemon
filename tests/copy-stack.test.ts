import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planStackCopy } from '../src/lib/copyStack'
import type { PublicStack } from '../src/lib/profileStacks'

const stack: PublicStack = {
  id: 'claude',
  name: 'A very long stack name that is exactly forty!',
  app: 'claude',
  color: 'teal',
  items: ['skill:a', 'agent:b', 'council:c', 'skill:gone'],
}
const catalog = new Map([
  ['skill:a', { version: '1.0.0', name: 'A', author: 'Ann' }],
  ['agent:b', { version: '2.0.0', name: 'B', author: 'Bo' }],
])

test('a copy pins public skills and agents at their current version', () => {
  const plan = planStackCopy(stack, catalog)
  assert.deepEqual(
    plan.items.map((i) => `${i.kind}:${i.id}@${i.version} by ${i.author}`),
    ['skill:a@1.0.0 by Ann', 'agent:b@2.0.0 by Bo'],
  )
  assert.equal(plan.councils.length, 1)
  assert.equal(plan.unavailable, 1)
})

test('the copy gets a name that fits the 40 character limit', () => {
  const plan = planStackCopy(stack, catalog)
  assert.ok(plan.name.length <= 40)
  assert.ok(plan.name.endsWith(' (copy)'))
})
