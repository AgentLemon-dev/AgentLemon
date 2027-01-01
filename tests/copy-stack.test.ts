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

test('a copy plans private copies of public skills, agents and councils', () => {
  const plan = planStackCopy(stack, catalog)
  assert.deepEqual(
    plan.items.map((i) => `${i.kind}:${i.id}`),
    ['skill:a', 'agent:b'],
  )
  assert.equal(plan.councils.length, 1)
  assert.equal(plan.unavailable, 1)
})

test('the copy uses the stack name within the 36 character limit', () => {
  const plan = planStackCopy(stack, catalog)
  assert.equal(plan.name, stack.name.slice(0, 36))
})
