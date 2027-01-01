import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  activityMetrics,
  addRule,
  addStack,
  appendActivity,
  buildStackBrief,
  capabilityChecks,
  copyItem,
  councilParts,
  coverage,
  createStarterDoc,
  deleteStack,
  feedRows,
  hourlyBuckets,
  itemsOn,
  markStackRead,
  MAX_ACTIVITY,
  MAX_PLACEMENTS,
  monogram,
  moveItem,
  moveRule,
  newStackId,
  placeNewItem,
  removeFromStack,
  renameItem,
  routeNewItem,
  setCouncilMember,
  setCouncilSplit,
  splitWarnings,
  stackAppFromHost,
  StackLimitError,
  readStackActivity,
  readStacksDoc,
  validateStackActivity,
  validateStacksDoc,
  type StackCouncilMember,
  type StackItem,
} from '../src/lib/stacks'
import type { StacksDoc } from '../src/types/stack'

const NOW = Date.parse('2026-12-05T12:00:00.000Z')
const T = new Date(NOW).toISOString()

const items: StackItem[] = [
  { kind: 'skill', id: 'cams45', version: '1.0.0', origin_app: 'claude' },
  {
    kind: 'agent',
    id: 'executive-strategy-memo',
    version: '2.0.0',
    origin_app: 'claude',
  },
  {
    kind: 'skill',
    id: 'weekly-plan',
    version: '1.1.0',
    origin_app: 'chatgpt',
    tags: ['planning'],
  },
  { kind: 'agent', id: 'site-upload', version: '1.0.0' },
]

const researchMembers: StackCouncilMember[] = [
  {
    ref: { kind: 'skill', id: 'research-source-check', version: '1.0.0' },
    role: 'source check',
    order: 1,
  },
  {
    ref: { kind: 'agent', id: 'web-researcher', version: '1.0.0' },
    role: 'researcher',
    order: 1,
  },
  {
    ref: { kind: 'agent', id: 'report-writer', version: '1.0.0' },
    role: 'writer',
    order: 2,
  },
]
const council = {
  kind: 'council' as const,
  id: 'sample-research-desk',
  version: '1.0.0',
  members: researchMembers,
  origin_app: 'claude',
}

function starter(): StacksDoc {
  return createStarterDoc([...items, council], T)
}

test('first run creates Claude and ChatGPT stacks and places items by origin', () => {
  const doc = starter()
  assert.deepEqual(
    doc.stacks.map(({ id, app }) => [id, app]),
    [
      ['claude', 'claude'],
      ['chatgpt', 'chatgpt'],
    ],
  )
  assert.deepEqual(
    doc.rules.map(({ when, to }) => [when, to]),
    [
      [{ saved_from: 'claude' }, 'claude'],
      [{ saved_from: 'chatgpt' }, 'chatgpt'],
    ],
  )
  assert.deepEqual(doc.placements['skill:cams45'].stacks, ['claude'])
  assert.deepEqual(doc.placements['skill:weekly-plan'].stacks, ['chatgpt'])
  assert.deepEqual(doc.placements['agent:site-upload'].stacks, [])
  assert.equal(validateStacksDoc(doc).ok, true)
  assert.deepEqual(coverage(doc, items), { covered: 3, total: 4 })
  assert.deepEqual(
    itemsOn(doc, null, items).map(({ id }) => id),
    ['site-upload'],
  )
})

test('stackAppFromHost maps only confirmed hosts', () => {
  assert.equal(stackAppFromHost('claude.ai'), 'claude')
  assert.equal(stackAppFromHost('CHATGPT.COM'), 'chatgpt')
  assert.equal(stackAppFromHost('gemini.google.com'), 'other')
  assert.equal(
    stackAppFromHost('oauth-redirect.googleusercontent.com'),
    'gemini',
  )
  assert.equal(
    stackAppFromHost('oauth-redirect-test.googleusercontent.com'),
    'gemini',
  )
  assert.equal(stackAppFromHost('vertexaisearch.cloud.google.com'), 'gemini')
  assert.equal(stackAppFromHost('evil.googleusercontent.com'), 'other')
  assert.equal(
    stackAppFromHost('oauth-redirect.googleusercontent.com.evil.test'),
    'other',
  )
  assert.equal(stackAppFromHost('localhost'), 'other')
  assert.equal(stackAppFromHost(undefined), 'other')
  assert.equal(stackAppFromHost('evilclaude.ai'), 'other')
})

test('routing: rules top to bottom, first match wins, then Unsorted', () => {
  let doc = starter()
  const planning = { kind: 'skill' as const, id: 'p', tags: ['planning'] }
  // Default rule: saved from Claude goes to Claude.
  assert.deepEqual(routeNewItem(doc, planning, 'claude'), ['claude'])
  // A tag rule added below does not beat the earlier saved_from rule...
  doc = addRule(doc, { tag: 'planning' }, 'chatgpt', T)
  assert.deepEqual(routeNewItem(doc, planning, 'claude'), ['claude'])
  // ...until it is moved to the top.
  doc = moveRule(doc, doc.rules.at(-1)!.id, 0, T, false)
  assert.deepEqual(routeNewItem(doc, planning, 'claude'), ['chatgpt'])
  // No rule at all: Unsorted, even when a stack's app matches. Turning off
  // the "saved from" rule must actually stop auto-fill.
  const bare = { ...doc, rules: [] }
  assert.deepEqual(routeNewItem(bare, planning, 'chatgpt'), [])
  assert.deepEqual(routeNewItem(bare, planning, 'other'), [])
  // Kind and capability rules.
  doc = addRule(bare, { kind: 'council' }, 'chatgpt', T)
  assert.deepEqual(routeNewItem(doc, { kind: 'council', id: 'c' }, 'other'), [
    'chatgpt',
  ])
  doc = addRule(bare, { needs: 'browse' }, 'claude', T)
  assert.deepEqual(
    routeNewItem(
      doc,
      { kind: 'skill', id: 'b', text: 'Open Claude in Chrome first.' },
      'other',
    ),
    ['claude'],
  )
  assert.deepEqual(
    routeNewItem(doc, { kind: 'skill', id: 'b', text: 'plain' }, 'other'),
    [],
  )
})

test('a hand move always beats a rule', () => {
  let doc = starter()
  doc = moveItem(doc, 'skill:cams45', 'claude', 'chatgpt', T)
  assert.equal(doc.placements['skill:cams45'].placed_by, 'user')
  assert.deepEqual(
    routeNewItem(doc, { kind: 'skill', id: 'cams45' }, 'claude'),
    ['chatgpt'],
  )
  const placed = placeNewItem(doc, { kind: 'skill', id: 'cams45' }, 'claude', T)
  assert.deepEqual(placed.stacks, ['chatgpt'])
  assert.equal(placed.doc, doc)
  // A new item is placed by the rule.
  const fresh = placeNewItem(doc, { kind: 'agent', id: 'new-one' }, 'claude', T)
  assert.deepEqual(fresh.doc.placements['agent:new-one'], {
    stacks: ['claude'],
    placed_by: 'rule',
    updated_at: T,
  })
})

test('copy, remove, and move from Unsorted', () => {
  let doc = starter()
  doc = copyItem(doc, 'skill:cams45', 'chatgpt', T)
  assert.deepEqual(doc.placements['skill:cams45'].stacks, ['claude', 'chatgpt'])
  doc = removeFromStack(doc, 'skill:cams45', 'claude', T)
  doc = removeFromStack(doc, 'skill:cams45', 'chatgpt', T)
  assert.deepEqual(doc.placements['skill:cams45'].stacks, [])
  doc = moveItem(doc, 'agent:site-upload', null, 'claude', T)
  assert.deepEqual(doc.placements['agent:site-upload'].stacks, ['claude'])
  assert.throws(() => moveItem(doc, 'agent:site-upload', null, 'nope', T))
})

test('deleting a stack sends its items to Unsorted, never away', () => {
  let doc = starter()
  doc = copyItem(doc, 'skill:weekly-plan', 'claude', T)
  doc = setCouncilMember(
    doc,
    'sample-research-desk',
    'agent:report-writer',
    'chatgpt',
    T,
  )
  doc = deleteStack(doc, 'chatgpt', T)
  assert.deepEqual(
    doc.stacks.map(({ id }) => id),
    ['claude'],
  )
  assert.ok(doc.rules.every(({ to }) => to === 'claude'))
  assert.ok(doc.placements['skill:weekly-plan'])
  assert.deepEqual(doc.placements['skill:weekly-plan'].stacks, ['claude'])
  assert.equal(Object.keys(doc.placements).length, items.length + 1)
  assert.equal(
    doc.placements['council:sample-research-desk'].members,
    undefined,
  )
  assert.equal(validateStacksDoc(doc).ok, true)
  const lonely = deleteStack(doc, 'claude', T)
  assert.deepEqual(lonely.placements['skill:cams45'].stacks, [])
  assert.deepEqual(coverage(lonely, items), { covered: 0, total: 4 })
})

test('council parts and handoffs follow the split', () => {
  let doc = starter()
  // Whole on Claude: no handoff.
  let parts = councilParts(doc, council)
  assert.equal(parts.split, false)
  assert.deepEqual(parts.handoffs, [])
  assert.deepEqual(parts.by_stack, [
    {
      stack: 'claude',
      stages: [1, 2],
      members: [
        'skill:research-source-check',
        'agent:web-researcher',
        'agent:report-writer',
      ],
    },
  ])
  // Split by stage: stage 1 on Claude, stage 2 on ChatGPT.
  doc = setCouncilSplit(
    doc,
    'sample-research-desk',
    {
      'skill:research-source-check': 'claude',
      'agent:web-researcher': 'claude',
      'agent:report-writer': 'chatgpt',
    },
    T,
  )
  parts = councilParts(doc, council)
  assert.equal(parts.split, true)
  assert.deepEqual(doc.placements['council:sample-research-desk'].stacks, [
    'claude',
    'chatgpt',
  ])
  assert.deepEqual(parts.handoffs, [
    { from_stage: 1, to_stage: 2, from_stack: 'claude', to_stack: 'chatgpt' },
  ])
  assert.deepEqual(
    parts.by_stack.map(({ stack, stages }) => [stack, stages]),
    [
      ['claude', [1]],
      ['chatgpt', [2]],
    ],
  )
  // Same stack across stages: no handoff.
  doc = setCouncilMember(
    doc,
    'sample-research-desk',
    'agent:report-writer',
    'claude',
    T,
  )
  assert.deepEqual(councilParts(doc, council).handoffs, [])
  // Moving a split council moves the members that ran there.
  doc = setCouncilMember(
    doc,
    'sample-research-desk',
    'agent:report-writer',
    'chatgpt',
    T,
  )
  doc = moveItem(doc, 'council:sample-research-desk', 'chatgpt', 'claude', T)
  assert.equal(
    doc.placements['council:sample-research-desk'].members?.[
      'agent:report-writer'
    ],
    'claude',
  )
})

test('split warnings: split stage, no stack, missing capability', () => {
  let doc = starter()
  doc = setCouncilSplit(
    doc,
    'sample-research-desk',
    {
      'skill:research-source-check': 'claude',
      'agent:web-researcher': 'chatgpt',
      'agent:report-writer': 'chatgpt',
    },
    T,
  )
  const chatgptNoBrowse = doc.stacks.map((stack) =>
    stack.id === 'chatgpt' ? { ...stack, capabilities: [] } : stack,
  )
  const texts = { 'agent:web-researcher': 'Use Deep Research for this.' }
  const warnings = splitWarnings(
    council,
    doc.placements['council:sample-research-desk'],
    chatgptNoBrowse,
    texts,
  )
  assert.deepEqual(
    warnings.map(({ code }) => code),
    ['stage_split', 'missing_capability'],
  )
  assert.equal(
    warnings[0].message,
    'Stage 1 runs on Claude and ChatGPT. You will start both yourself.',
  )
  assert.match(warnings[1].message, /web-researcher needs to browse the web/)
  assert.deepEqual(
    capabilityChecks(
      council,
      doc.placements['council:sample-research-desk'],
      doc.stacks,
      texts,
    ),
    ['ChatGPT can browse the web'],
  )
  // A council with no stack: every member warns.
  const none = splitWarnings(council, undefined, doc.stacks)
  assert.deepEqual(
    none.map(({ code }) => code),
    ['no_stack', 'no_stack', 'no_stack'],
  )
})

test('the brief matches the agreed format', () => {
  let doc = starter()
  doc = setCouncilSplit(
    doc,
    'sample-research-desk',
    {
      'skill:research-source-check': 'claude',
      'agent:web-researcher': 'claude',
      'agent:report-writer': 'chatgpt',
    },
    T,
  )
  const all = [...items, council]
  assert.equal(
    buildStackBrief(doc, 'claude', all),
    [
      '# Your AgentLemon stack: Claude',
      'You cover the 3 items below. When the user asks for one, load it with get_item and run it here.',
      '',
      'Skills',
      '- cams45@1.0.0',
      'Agents',
      '- executive-strategy-memo@2.0.0',
      'Councils (your part only)',
      '- sample-research-desk: stage 1. Tell the user when you finish so they can start stage 2 on ChatGPT. Give them your output to paste there.',
      '',
      'Not on this list? Tell the user which stack covers it, and ask before running it.',
    ].join('\n'),
  )
  assert.equal(
    buildStackBrief(doc, 'chatgpt', all),
    [
      '# Your AgentLemon stack: ChatGPT',
      'You cover the 2 items below. When the user asks for one, load it with get_item and run it here.',
      '',
      'Skills',
      '- weekly-plan@1.1.0',
      'Councils (your part only)',
      "- sample-research-desk: stage 2. Ask the user for stage 1's output from Claude first.",
      '',
      'Not on this list? Tell the user which stack covers it, and ask before running it.',
    ].join('\n'),
  )
  // An unsplit council is listed whole with its version.
  const whole = buildStackBrief(starter(), 'claude', all)
  assert.match(whole, /\n- sample-research-desk@1\.0\.0\n/)
  // An empty stack says so.
  const { doc: withGemini, stack } = addStack(
    doc,
    { name: 'Gemini', app: 'gemini', color: 'pink', capabilities: [] },
    { mode: 'empty' },
    all,
    T,
  )
  assert.match(
    buildStackBrief(withGemini, stack.id, all),
    /^# Your AgentLemon stack: Gemini\nYou cover no items yet\.\n\nNot on this list/,
  )
})

test('new stacks: start modes, default rule, unique ids', () => {
  const doc = starter()
  const copied = addStack(
    doc,
    { name: 'Claude', app: 'claude', color: 'ink', capabilities: [] },
    { mode: 'copy', from: 'claude' },
    items,
    T,
  )
  assert.equal(copied.stack.id, 'claude-2')
  // Claude already has a saved_from rule, so no second one is added.
  assert.equal(copied.doc.rules.length, doc.rules.length)
  assert.ok(copied.doc.placements['skill:cams45'].stacks.includes('claude-2'))
  const tagged = addStack(
    doc,
    { name: 'Gemini', app: 'gemini', color: 'pink', capabilities: [] },
    { mode: 'tag', tag: 'planning' },
    items,
    T,
  )
  assert.deepEqual(tagged.doc.placements['skill:weekly-plan'].stacks, [
    'chatgpt',
    'gemini',
  ])
  assert.deepEqual(tagged.doc.rules.at(-1), {
    id: 'r3',
    when: { saved_from: 'gemini' },
    to: 'gemini',
  })
  assert.equal(newStackId(null, '  My Cursor!! '), 'my-cursor')
  assert.equal(monogram('ChatGPT'), 'Ch')
  assert.equal(monogram('claude'), 'Cl')
})

test('validation enforces caps and references', () => {
  const doc = starter()
  assert.equal(validateStacksDoc({ ...doc, extra: 1 }).ok, false)
  assert.equal(
    validateStacksDoc({ ...doc, stacks_schema_version: 2 }).ok,
    false,
  )
  assert.equal(
    validateStacksDoc({
      ...doc,
      rules: [{ id: 'x', when: { saved_from: 'claude' }, to: 'missing' }],
    }).ok,
    false,
  )
  assert.equal(
    validateStacksDoc({
      ...doc,
      placements: {
        'skill:cams45': {
          stacks: ['missing'],
          placed_by: 'rule',
          updated_at: T,
        },
      },
    }).ok,
    false,
  )
  assert.equal(
    validateStacksDoc({
      ...doc,
      placements: {
        'skill:cams45': {
          stacks: [],
          placed_by: 'rule',
          updated_at: T,
          members: { 'agent:a': 'claude' },
        },
      },
    }).ok,
    false,
  )
  const many = Object.fromEntries(
    Array.from({ length: MAX_PLACEMENTS + 1 }, (_, i) => [
      `skill:s${i}`,
      { stacks: [], placed_by: 'rule', updated_at: T },
    ]),
  )
  assert.equal(validateStacksDoc({ ...doc, placements: many }).ok, false)
  const full = { ...doc, placements: { ...many } } as StacksDoc
  delete (full.placements as Record<string, unknown>)['skill:s0']
  assert.throws(
    () => placeNewItem(full, { kind: 'agent', id: 'one-more' }, 'claude', T),
    StackLimitError,
  )
})

test('read marks are throttled to once per 10 minutes', () => {
  const doc = starter()
  const first = markStackRead(doc, 'claude', NOW)
  assert.ok(first)
  assert.equal(first.stacks[0].last_read_at, T)
  assert.equal(markStackRead(first, 'claude', NOW + 9 * 60_000), null)
  assert.ok(markStackRead(first, 'claude', NOW + 10 * 60_000))
  assert.equal(markStackRead(doc, 'missing', NOW), null)
})

test('activity log keeps the newest 300 and feeds metrics, buckets, and rows', () => {
  let log = null as ReturnType<typeof appendActivity> | null
  for (let i = 0; i < MAX_ACTIVITY + 5; i++)
    log = appendActivity(log, {
      at: new Date(NOW - (MAX_ACTIVITY + 5 - i) * 1000).toISOString(),
      type: 'read',
      stack: 'claude',
    })
  assert.equal(log!.events.length, MAX_ACTIVITY)
  assert.equal(validateStackActivity(log).ok, true)
  const hour = 60 * 60 * 1000
  const events = [
    {
      at: new Date(NOW - 30 * hour).toISOString(),
      type: 'load' as const,
      stack: 'claude',
    },
    {
      at: new Date(NOW - 2 * hour).toISOString(),
      type: 'load' as const,
      stack: 'claude',
      item: 'skill:cams45' as const,
    },
    {
      at: new Date(NOW - 60_000).toISOString(),
      type: 'load' as const,
      stack: 'chatgpt',
      item: 'skill:weekly-plan' as const,
    },
    {
      at: new Date(NOW - 3 * 24 * hour).toISOString(),
      type: 'save' as const,
      stack: 'claude',
      item: 'skill:cams45' as const,
    },
    {
      at: new Date(NOW - 10_000).toISOString(),
      type: 'move' as const,
      stack: 'chatgpt',
      item: 'skill:cams45' as const,
    },
  ]
  const metrics = activityMetrics(events, NOW)
  assert.equal(metrics.loads_24h, 2)
  assert.equal(metrics.saves_7d, 1)
  assert.equal(metrics.handoffs_7d, 0)
  assert.equal(metrics.loads_spark[21], 1)
  assert.equal(metrics.loads_spark[23], 1)
  assert.equal(metrics.saves_spark[3], 1)
  const buckets = hourlyBuckets(events, starter().stacks, NOW)
  assert.equal(buckets.claude[21].loads, 1)
  assert.equal(buckets.chatgpt[23].total, 2)
  const rows = feedRows(events, starter())
  assert.deepEqual(
    rows.map(({ tag, text }) => `${tag} ${text}`),
    [
      'MOVE Moved cams45 to ChatGPT',
      'SAVE Saved cams45 into the Claude stack',
      'LOAD ChatGPT loaded weekly-plan',
      'LOAD Claude loaded cams45',
      'LOAD Claude loaded an item',
    ],
  )
  assert.equal(
    validateStackActivity({ ...log, events: [{ at: T, type: 'nope' }] }).ok,
    false,
  )
})

test('the Worker readers accept exactly what the zod schemas accept', () => {
  let doc = starter()
  doc = setCouncilMember(
    doc,
    'sample-research-desk',
    'agent:report-writer',
    'chatgpt',
    T,
  )
  doc = markStackRead(doc, 'claude', NOW)!
  doc = addRule(doc, { needs: 'browse' }, 'claude', T)
  doc = addRule(doc, { tag: 'c++ tools' }, 'chatgpt', T)
  doc = addRule(doc, { kind: 'council' }, 'chatgpt', T)
  const placement = doc.placements['skill:cams45']
  const stack = doc.stacks[0]
  const cases: unknown[] = [
    doc,
    { ...doc, extra: 1 },
    { ...doc, stacks_schema_version: 2 },
    { ...doc, updated_at: 'not a date' },
    { ...doc, stacks: [...doc.stacks, doc.stacks[0]] },
    { ...doc, stacks: [{ ...stack, name: '   ' }] },
    { ...doc, stacks: [{ ...stack, name: 'x'.repeat(41) }] },
    { ...doc, stacks: [{ ...stack, app: 'bard' }] },
    { ...doc, stacks: [{ ...stack, capabilities: ['code', 'code'] }] },
    { ...doc, stacks: [{ ...stack, last_read_at: 'soon' }] },
    { ...doc, stacks: [{ ...stack, logo: 'x' }] },
    { ...doc, rules: [{ id: 'r1', when: { tag: 'Upper' }, to: 'claude' }] },
    { ...doc, rules: [{ id: 'r1', when: {}, to: 'claude' }] },
    {
      ...doc,
      rules: [{ id: 'r1', when: { tag: 'a', kind: 'skill' }, to: 'claude' }],
    },
    { ...doc, rules: [{ id: 'r1', when: { needs: 'fly' }, to: 'claude' }] },
    {
      ...doc,
      rules: [doc.rules[0], { ...doc.rules[1], id: doc.rules[0].id }],
    },
    { ...doc, placements: { 'thing:x': placement } },
    { ...doc, placements: { 'skill:Bad': placement } },
    {
      ...doc,
      placements: { 'skill:a': { ...placement, placed_by: 'robot' } },
    },
    {
      ...doc,
      placements: { 'skill:a': { ...placement, stacks: ['claude', 'claude'] } },
    },
    {
      ...doc,
      placements: {
        'council:a': { ...placement, members: { 'council:b': 'claude' } },
      },
    },
    {
      ...doc,
      placements: {
        'council:a': { ...placement, members: { 'agent:b': 'nowhere' } },
      },
    },
    'nope',
    null,
  ]
  for (const [index, value] of cases.entries()) {
    const zod = validateStacksDoc(value)
    const fast = readStacksDoc(value)
    assert.equal(fast !== null, zod.ok, `case ${index}`)
    if (zod.ok) assert.deepEqual(fast, zod.value, `case ${index}`)
  }
  const log = appendActivity(null, {
    at: T,
    type: 'save',
    stack: 'claude',
    item: 'skill:cams45',
    detail: 'Claude',
  })
  const event = log.events[0]
  const logs: unknown[] = [
    log,
    { ...log, extra: 1 },
    { ...log, events: [{ ...event, type: 'nap' }] },
    { ...log, events: [{ ...event, item: 'skill:Bad' }] },
    { ...log, events: [{ ...event, detail: 'x'.repeat(201) }] },
    { ...log, events: [{ ...event, at: 'later' }] },
    { ...log, events: Array.from({ length: 400 }, () => event) },
    { ...log, events: Array.from({ length: 401 }, () => event) },
  ]
  for (const [index, value] of logs.entries()) {
    const zod = validateStackActivity(value)
    const fast = readStackActivity(value)
    assert.equal(fast !== null, zod.ok, `log case ${index}`)
    if (zod.ok) assert.deepEqual(fast, zod.value, `log case ${index}`)
  }
})

test('publishing a council member at a new address carries its AI assignment', () => {
  const current = starter()
  const key = 'council:example'
  const split = {
    ...current,
    placements: {
      ...current.placements,
      [key]: {
        stacks: ['claude', 'chatgpt'],
        members: { 'skill:original': 'chatgpt' },
        placed_by: 'user' as const,
        updated_at: T,
      },
    },
  }
  const moved = renameItem(split, 'skill:original', 'skill:published', T)
  assert.deepEqual(moved.placements[key].members, {
    'skill:published': 'chatgpt',
  })
  assert.deepEqual(moved.placements[key].stacks, ['claude', 'chatgpt'])
})
