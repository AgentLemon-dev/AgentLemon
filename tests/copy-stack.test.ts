import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  formatCopyStackMessage,
  formatRemovalNotice,
  planStackCopy,
  resolveLiveStatus,
} from '../src/lib/copyStack'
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

test('resolveLiveStatus handles all six status cases', () => {
  const v = { v: ['skill_good'], u: ['skill_bad'] }
  const emptyPulled = new Set<string>()

  // 1. Public and Verified
  assert.deepEqual(
    resolveLiveStatus({
      kind: 'skill',
      id: 'good',
      inStackPending: false,
      seenPublicBefore: false,
      pulled: emptyPulled,
      verification: v,
      live: {
        kind: 'ok',
        visibility: 'public',
        review_status: 'approved',
        name: 'Good Skill',
      },
    }),
    { status: 'verified', name: 'Good Skill' },
  )

  // 2. Public and Pending (absent from verification.json)
  assert.deepEqual(
    resolveLiveStatus({
      kind: 'skill',
      id: 'waiting',
      inStackPending: true,
      seenPublicBefore: false,
      pulled: emptyPulled,
      verification: v,
      live: {
        kind: 'ok',
        visibility: 'public',
        review_status: 'approved',
        name: 'Waiting Skill',
      },
    }),
    { status: 'pending', name: 'Waiting Skill', seenPublic: true },
  )

  // 3. Public and Unverified
  assert.deepEqual(
    resolveLiveStatus({
      kind: 'skill',
      id: 'bad',
      inStackPending: true,
      seenPublicBefore: true,
      pulled: emptyPulled,
      verification: v,
      live: {
        kind: 'ok',
        visibility: 'public',
        review_status: 'approved',
        name: 'Movie Vibe Picker',
      },
    }),
    { status: 'unverified', name: 'Movie Vibe Picker' },
  )

  // 4. Pulled or missing
  assert.deepEqual(
    resolveLiveStatus({
      kind: 'skill',
      id: 'pulled-one',
      inStackPending: true,
      seenPublicBefore: true,
      pulled: new Set(['skill:pulled-one']),
      verification: v,
      live: { kind: 'denied' },
      staticName: 'Pulled One',
    }),
    { status: 'removed', name: 'Pulled One', reason: 'pulled' },
  )
  assert.deepEqual(
    resolveLiveStatus({
      kind: 'agent',
      id: 'deleted',
      inStackPending: true,
      seenPublicBefore: false,
      pulled: emptyPulled,
      verification: v,
      live: { kind: 'missing' },
    }),
    { status: 'removed', name: null, reason: 'missing' },
  )

  // 5. Permission denied: never seen public vs seen public
  assert.deepEqual(
    resolveLiveStatus({
      kind: 'skill',
      id: 'new-item',
      inStackPending: true,
      seenPublicBefore: false,
      pulled: emptyPulled,
      verification: v,
      live: { kind: 'denied' },
    }),
    { status: 'pending', name: null, seenPublic: false },
  )
  assert.deepEqual(
    resolveLiveStatus({
      kind: 'skill',
      id: 'was-public',
      inStackPending: false,
      seenPublicBefore: true,
      pulled: emptyPulled,
      verification: v,
      live: { kind: 'denied' },
    }),
    { status: 'removed', name: null, reason: 'not_public' },
  )

  // 6. Failed reads never remove anything
  assert.deepEqual(
    resolveLiveStatus({
      kind: 'skill',
      id: 'good',
      inStackPending: true,
      seenPublicBefore: true,
      pulled: null,
      verification: v,
      live: { kind: 'error' },
    }),
    { status: 'unknown' },
  )
  assert.deepEqual(
    resolveLiveStatus({
      kind: 'skill',
      id: 'good',
      inStackPending: true,
      seenPublicBefore: true,
      pulled: emptyPulled,
      verification: null,
      live: {
        kind: 'ok',
        visibility: 'public',
        review_status: 'approved',
        name: 'Good Skill',
      },
    }),
    { status: 'pending', name: 'Good Skill', seenPublic: true },
  )
})

test('councils wait until the council and every member are verified', () => {
  const v = { v: ['council_c1', 'agent_a1'], u: [] }
  const emptyPulled = new Set<string>()
  const councilLive = {
    kind: 'ok' as const,
    visibility: 'public' as const,
    review_status: 'approved' as const,
    name: 'Exam Council',
  }

  assert.equal(
    resolveLiveStatus({
      kind: 'council',
      id: 'c1',
      inStackPending: true,
      seenPublicBefore: true,
      pulled: emptyPulled,
      verification: v,
      live: councilLive,
      memberStatuses: [
        { status: 'verified', name: 'A1' },
        { status: 'pending', name: 'S1', seenPublic: true },
      ],
    }).status,
    'pending',
  )

  assert.equal(
    resolveLiveStatus({
      kind: 'council',
      id: 'c1',
      inStackPending: true,
      seenPublicBefore: true,
      pulled: emptyPulled,
      verification: v,
      live: councilLive,
      memberStatuses: [
        { status: 'verified', name: 'A1' },
        { status: 'verified', name: 'S1' },
      ],
    }).status,
    'verified',
  )
})

test('copy and removal messages match the plain-word wording', () => {
  assert.equal(
    formatCopyStackMessage({
      name: 'Exam prep',
      readyCount: 1,
      waitingCount: 1,
      unverifiedNames: [],
      unavailableNames: [],
      unnamedUnavailableCount: 0,
    }),
    'Copied as Exam prep. 1 item is ready and 1 is waiting for its check.',
  )
  assert.equal(
    formatCopyStackMessage({
      name: 'Exam prep',
      readyCount: 1,
      waitingCount: 0,
      unverifiedNames: ['Movie Vibe Picker'],
      unavailableNames: [],
      unnamedUnavailableCount: 0,
    }),
    "Copied as Exam prep. 1 item is ready. Movie Vibe Picker didn't pass AgentLemon's check, so it wasn't copied.",
  )
  assert.equal(
    formatRemovalNotice({
      kind: 'skill',
      stackName: 'Exam prep',
      status: 'unverified',
      name: 'Movie Vibe Picker',
    }),
    "Movie Vibe Picker didn't pass AgentLemon's check, so it was removed from Exam prep.",
  )
  assert.equal(
    formatRemovalNotice({
      kind: 'skill',
      stackName: 'Exam prep',
      status: 'removed',
      name: null,
    }),
    "1 skill was removed from Exam prep because it isn't public anymore.",
  )
})
