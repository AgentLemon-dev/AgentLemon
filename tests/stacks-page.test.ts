import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  isStale,
  LIVE_INFO,
  LIVE_LABEL,
  liveStatus,
  retryDelay,
  sameValue,
} from '../src/components/stacks/live'
import {
  BENCH_LABEL,
  createStarterDoc,
  feedRows,
  removeFromStack,
  stackName,
  type StackItem,
} from '../src/lib/stacks'
import type { ActivityEvent, StackColor } from '../src/types/stack'

const root = join(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const T = '2026-12-05T12:00:00.000Z'

const items: StackItem[] = [
  { kind: 'skill', id: 'cams45', version: '1.0.0', origin_app: 'claude' },
  { kind: 'skill', id: 'loose', version: '1.0.0', origin_app: null },
]

/* ---------- On the bench ---------- */

test('items no stack covers are "Not in an AI yet"; the stored id stays unsorted', () => {
  const doc = createStarterDoc(items, T)
  assert.equal(BENCH_LABEL, 'Not in an AI yet')
  assert.equal(stackName(doc, null), 'Not in an AI yet')
  assert.equal(stackName(doc, 'gone'), 'Not in an AI yet')
  // Storage is unchanged: still an empty stacks array, no new field.
  assert.deepEqual(doc.placements['skill:loose'].stacks, [])
  const off = removeFromStack(doc, 'skill:cams45', 'claude', T)
  assert.deepEqual(off.placements['skill:cams45'].stacks, [])
  assert.deepEqual(Object.keys(off.placements['skill:cams45']).sort(), [
    'placed_by',
    'stacks',
    'updated_at',
  ])
})

test('the feed says "Not in an AI yet" for unplaced saves and moves off a stack', () => {
  const doc = createStarterDoc(items, T)
  const events: ActivityEvent[] = [
    { at: T, type: 'save', item: 'skill:loose', detail: 'Gemini' },
    { at: T, type: 'move', item: 'skill:cams45' },
  ]
  assert.deepEqual(
    feedRows(events, doc).map(({ text }) => text),
    [
      'Moved cams45 to Not in an AI yet',
      'Saved loose from Gemini to Not in an AI yet',
    ],
  )
})

test('no user-facing "Unsorted" is left on the Stacks pages', () => {
  const files = [
    // Work categories (README section 4, 2026-12-13) use "Unsorted" on purpose:
    // it means "no category", a different thing from the AI bench.
    ...readdirSync(join(root, 'src/components/stacks'))
      .filter((name) => /\.tsx?$/.test(name))
      .filter((name) => !/WorkCategories|ItemDialog/.test(name))
      .map((name) => `src/components/stacks/${name}`),
    'src/pages/StacksPage.tsx',
    'src/pages/StackSettingsPage.tsx',
    'src/lib/stacks.ts',
    'packages/connector/src/stacks.ts',
  ]
  const hits: string[] = []
  for (const file of files)
    for (const [index, line] of read(file).split('\n').entries()) {
      const code = line.trim()
      // Comments may still name the stored state.
      if (code.startsWith('*') || code.startsWith('/')) continue
      if (/\bUnsorted\b/.test(code)) hits.push(`${file}:${index + 1}`)
    }
  assert.deepEqual(hits, [])
})

/* ---------- Feed keys ---------- */

test('feed row keys survive the log being trimmed or growing', () => {
  const doc = createStarterDoc(items, T)
  const event = (minute: number): ActivityEvent => ({
    at: `2026-12-05T12:${String(minute).padStart(2, '0')}:00.000Z`,
    type: 'load',
    stack: 'claude',
    item: 'skill:cams45',
  })
  const before = feedRows([event(1), event(2), event(3)], doc)
  const after = feedRows([event(2), event(3), event(4)], doc)
  const keys = new Map(before.map((row) => [row.at, row.key]))
  for (const row of after)
    if (keys.has(row.at)) assert.equal(row.key, keys.get(row.at))
  // Two identical events still get two keys.
  const twins = feedRows([event(5), event(5)], doc)
  assert.notEqual(twins[0].key, twins[1].key)
})

/* ---------- Nucleus ---------- */

type Rgb = readonly [number, number, number]
function parseHex(value: string | undefined): Rgb | null {
  const m = /^#([0-9a-f]{6})$/i.exec(value ?? '')
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
]
const lum = ([r, g, b]: Rgb) => {
  const f = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('the count stays AA on every stack color and every blend of them', () => {
  const css = read('src/theme/stacks.css')
  const value = (name: string): Rgb => {
    const hex = new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(css)?.[1]
    const rgb = parseHex(hex)
    assert.ok(rgb, name)
    return rgb
  }
  const ink = value('--st-tile-ink')
  const names: StackColor[] = [
    'teal',
    'orange',
    'pink',
    'green',
    'purple',
    'ink',
  ]
  const fills = names.map((name) => value(`--st-c-${name}`))
  let worst = Infinity
  for (const a of fills)
    for (const b of fills)
      for (let step = 0; step <= 10; step++)
        worst = Math.min(worst, contrast(mix(a, b, step / 10), ink))
  // Three-way blends too, sampled.
  for (const a of fills)
    for (const b of fills)
      for (const c of fills)
        worst = Math.min(worst, contrast(mix(mix(a, b, 0.5), c, 1 / 3), ink))
  assert.ok(worst >= 4.5, `worst contrast ${worst.toFixed(2)}`)
})

test('the nucleus moves with transforms only and stills under reduced motion', () => {
  const css = read('src/theme/stacks.css')
  for (const name of ['st-orbit-x', 'st-orbit-y', 'st-breathe']) {
    const body = new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(
      css,
    )?.[1]
    assert.ok(body, name)
    const properties = [...body.matchAll(/^\s*([a-z-]+):/gm)].map((m) => m[1])
    assert.deepEqual([...new Set(properties)], ['transform'], name)
  }
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*\.st-map \*/)
  assert.match(css, /\.st-paused \*[\s\S]*animation-play-state: paused/)
})

/* ---------- Live ---------- */

test('the chip: Live only while connected, Paused when hidden, Offline on error', () => {
  assert.equal(liveStatus(true, 'live'), 'live')
  assert.equal(liveStatus(true, 'offline'), 'offline')
  assert.equal(liveStatus(true, 'connecting'), 'connecting')
  assert.equal(liveStatus(false, 'live'), 'paused')
  assert.equal(liveStatus(false, 'offline'), 'paused')
  assert.equal(LIVE_LABEL.live, 'Live')
  assert.equal(LIVE_LABEL.paused, 'Paused')
  assert.equal(LIVE_LABEL.offline, 'Offline')
  assert.equal(
    LIVE_INFO,
    "Shows when an AI opens, reads or saves your items through AgentLemon, and when you move things here. It can't see chats or councils while they run.",
  )
})

test('a snapshot that only echoes a write is recognized, whatever its key order', () => {
  const doc = createStarterDoc(items, T)
  const reordered = JSON.parse(
    JSON.stringify(doc, Object.keys(doc).sort().reverse()),
  ) as typeof doc
  reordered.placements = { ...doc.placements }
  assert.ok(sameValue(doc, { ...reordered, ...doc }))
  const shuffled = Object.fromEntries(Object.entries(doc).reverse())
  assert.ok(sameValue(doc, shuffled))
  assert.ok(!sameValue(doc, { ...doc, updated_at: '2026-12-06T00:00:00.000Z' }))
  assert.ok(sameValue(null, null))
  assert.ok(!sameValue(doc, null))
})

test('an older snapshot that arrives during a write is dropped', () => {
  const older = { updated_at: '2026-12-05T12:00:00.000Z' }
  const newer = { updated_at: '2026-12-05T12:00:01.000Z' }
  assert.equal(isStale(older, newer), true)
  assert.equal(isStale(newer, newer), false)
  assert.equal(isStale(newer, older), false)
  assert.equal(isStale(null, newer), false)
})

test('the listener retries with backoff, never faster than every 5 seconds', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 9].map(retryDelay),
    [5000, 10000, 20000, 40000, 60000, 60000],
  )
})

test('the stacks store listens with onSnapshot to both owner documents', () => {
  const source = read('src/services/stackStore.ts')
  assert.match(source, /onSnapshot\(\s*stacksRef\(\)/)
  assert.match(source, /onSnapshot\(\s*activityRef\(\)/)
  const hook = read('src/components/stacks/useStacks.ts')
  assert.match(hook, /if \(!visible\) return/)
  assert.doesNotMatch(hook, /store\.current\.load\(\)/)
})

test('a failed stack load replaces SDK diagnostics with useful feedback', async () => {
  const { describeStackLoadError } =
    await import('../src/components/stacks/live')
  const offline = Object.assign(
    new Error('Failed to get documents from server.'),
    { code: 'unavailable' },
  )
  assert.equal(
    describeStackLoadError(offline),
    'Could not reach the server. Check your connection and try again.',
  )
  assert.equal(
    describeStackLoadError(new Error('Your stacks could not be read.')),
    'Your stacks could not be read.',
  )
})

test('optimistic stack writes wait for a failed earlier write to roll back', async () => {
  const { createStackWriteQueue } =
    await import('../src/components/stacks/live')
  const write = createStackWriteQueue()
  const calls: string[] = []
  let finish!: () => void
  const hold = new Promise<void>((resolve) => {
    finish = resolve
  })
  const first = write(async () => {
    calls.push('first preview')
    await hold
    calls.push('first rollback')
    throw new Error('write rejected')
  })
  const second = write(async () => {
    calls.push('second preview')
  })
  const rejected = assert.rejects(first, /write rejected/)
  await Promise.resolve()
  assert.deepEqual(calls, ['first preview'])
  finish()
  await Promise.all([rejected, second])
  assert.deepEqual(calls, ['first preview', 'first rollback', 'second preview'])
})
