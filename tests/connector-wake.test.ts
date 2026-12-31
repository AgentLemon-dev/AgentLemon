import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createConnector } from '../packages/connector/src/connector'
import {
  ACCOUNT_GAP_MS,
  ACCOUNT_HOURLY_STARTS,
  createWake,
  FRESH_MS,
  HOURLY_STARTS,
  REMOVAL_HOURLY_TRIES,
  REMOVAL_TRIES,
  WAKE_PATH,
} from '../packages/connector/src/wake'
import { REMOVAL_STARTS_A_DAY } from '../packages/connector/src/exportTrigger'
import { runUntilClear, type Summary } from '../scripts/safetyReview'
import { TRY_AFTER_MS, tryAFewTimes } from '../src/services/wakeJobs'

const NOW = Date.UTC(2026, 11, 30, 12)
const env = {
  GITHUB_DISPATCH_TOKEN: 'ghp_never_logged',
  GITHUB_REPO: 'AgentLemon-dev/AgentLemon',
}
const jwt = (sub: string, email_verified = true) =>
  `h.${Buffer.from(JSON.stringify({ sub, email_verified })).toString('base64url')}.s`
const record = (
  visibility: string,
  review_status: string,
  at = NOW - 1000,
) => ({
  fields: {
    visibility: { stringValue: visibility },
    review_status: { stringValue: review_status },
  },
  updateTime: new Date(at).toISOString(),
})

/** `docs` is what Firestore lets this caller read; `null` is a refusal. */
function setup(docs: Record<string, object | null>, github = 204) {
  const clock = { now: NOW }
  const started: string[] = []
  const reads: string[] = []
  const wake = createWake({
    now: () => clock.now,
    fetcher: async (url, init) => {
      if (url.startsWith('https://api.github.com/')) {
        started.push(url.split('/workflows/')[1])
        return new Response(null, { status: github })
      }
      assert.match(
        String((init?.headers as Record<string, string>).Authorization),
        /^Bearer /,
      )
      const path = new URL(url).pathname.split('/documents/')[1]
      reads.push(path)
      if (docs[path] === null) return Response.json({}, { status: 403 })
      return docs[path]
        ? Response.json(docs[path])
        : Response.json({}, { status: 404 })
    },
  })
  const handle = createConnector({ wake: { path: WAKE_PATH, handle: wake } })
  const post = async (body: unknown, token: string | null = jwt('alice')) => {
    const response = await handle(
      new Request(`https://connector.test${WAKE_PATH}`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
      env as never,
    )
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*')
    return {
      status: response.status,
      woken: ((await response.json()) as { woken: boolean }).woken,
    }
  }
  return { started, reads, post, handle, clock }
}

test('a new public item starts the review once, however often it is asked', async () => {
  const t = setup({ 'skills/a': record('public', 'pending') })
  assert.deepEqual(await t.post({ kind: 'skill', id: 'a' }), {
    status: 200,
    woken: true,
  })
  assert.equal((await t.post({ kind: 'skill', id: 'a' })).woken, false)
  assert.deepEqual(t.started, ['safety-review.yml/dispatches'])
})

test('an edit of a live item starts the review', async () => {
  const t = setup({
    'agents/a': record('public', 'approved'),
    'agent_edits/a': record('public', 'pending'),
  })
  assert.equal((await t.post({ kind: 'agent', id: 'a' })).woken, true)
  assert.deepEqual(t.reads, ['agents/a', 'agent_edits/a'])
})

test('nothing starts for items that do not wait, are old, or are not theirs', async () => {
  for (const doc of [
    record('private', 'pending'),
    record('friends', 'pending'),
    record('public', 'approved'),
    record('public', 'rejected'),
    record('public', 'pending', NOW - FRESH_MS),
    null,
  ]) {
    const t = setup({ 'councils/a': doc })
    assert.equal((await t.post({ kind: 'council', id: 'a' })).woken, false)
    assert.deepEqual(t.started, [])
  }
})

test('bad requests are refused before any read', async () => {
  const t = setup({})
  for (const [body, status] of [
    [{ kind: 'skill', id: '../admins/x' }, 400],
    [{ kind: 'constructor', id: 'a' }, 400],
    [{ kind: 'skill' }, 400],
    [null, 400],
    ['not json', 400],
    ['x'.repeat(2000), 400],
  ] as const)
    assert.equal((await t.post(body)).status, status)
  assert.equal((await t.post({ kind: 'skill', id: 'a' }, null)).status, 401)
  assert.equal(
    (await t.handle(new Request(`https://connector.test${WAKE_PATH}`))).status,
    405,
  )
  const preflight = await t.handle(
    new Request(`https://connector.test${WAKE_PATH}`, { method: 'OPTIONS' }),
  )
  assert.equal(preflight.status, 204)
  assert.match(
    preflight.headers.get('Access-Control-Allow-Headers') ?? '',
    /Authorization/,
  )
  assert.deepEqual([t.reads, t.started], [[], []])
})

test('only an admin starts a rebuild after a review decision', async () => {
  const t = setup({ 'admins/boss': { updateTime: 'x' }, 'admins/eve': null })
  assert.equal((await t.post({ kind: 'export' }, jwt('boss'))).woken, true)
  for (const token of [jwt('alice'), jwt('eve')])
    assert.equal((await t.post({ kind: 'export' }, token)).status, 403)
  assert.deepEqual(t.started, ['ci.yml/dispatches'])
})

test('only an admin starts the freeze job', async () => {
  const t = setup({ 'admins/boss': { updateTime: 'x' }, 'admins/eve': null })
  assert.equal((await t.post({ kind: 'freeze' }, jwt('boss'))).woken, true)
  for (const token of [jwt('alice'), jwt('eve')])
    assert.equal((await t.post({ kind: 'freeze' }, token)).status, 403)
  for (const token of [jwt('a/b'), 'junk'])
    assert.equal((await t.post({ kind: 'freeze' }, token)).status, 401)
  assert.deepEqual(t.started, ['account-freeze.yml/dispatches'])
})

test('a start GitHub refused can be asked for again', async () => {
  const t = setup({ 'skills/a': record('public', 'pending') }, 500)
  const original = console.error
  console.error = () => {}
  try {
    assert.equal((await t.post({ kind: 'skill', id: 'a' })).status, 502)
    assert.equal((await t.post({ kind: 'skill', id: 'a' })).woken, false)
  } finally {
    console.error = original
  }
  assert.equal(t.started.length, 2)
})

const summary = (part: Partial<Summary>): Summary => ({
  published: 0,
  approved: 0,
  rejected: 0,
  unsure: 0,
  waiting: 0,
  rechecked: 0,
  ...part,
})

test('the review repeats while items wait, and stops to publish', async () => {
  const run = async (passes: Partial<Summary>[]) => {
    let clock = 0
    let count = 0
    const total = await runUntilClear(
      async () => summary(passes[Math.min(count++, passes.length - 1)]),
      async (ms) => void (clock += ms),
      () => clock,
    )
    return { total, count }
  }
  // Nothing waits: one pass, as for almost every run.
  assert.equal((await run([{}])).count, 1)
  const cleared = await run([
    { approved: 2, waiting: 3 },
    { approved: 2, waiting: 1 },
    { unsure: 1 },
  ])
  assert.equal(cleared.count, 3)
  assert.deepEqual(cleared.total, summary({ approved: 4, unsure: 1 }))
  // A harmful item came down: finish now so the rebuild removes it.
  assert.equal((await run([{ rejected: 1, waiting: 2 }])).count, 1)
  // A new item went public: finish now so the catalog rebuild starts.
  assert.equal(
    (await run([{ waiting: 2 }, { published: 1, waiting: 2 }])).count,
    2,
  )
  // Out of quota for the day: give up before the next timed run.
  assert.equal((await run([{ waiting: 1 }])).count, 4)
})

const shared = (at = NOW - 1000, count = 1) => ({
  fields: {
    stacks: { arrayValue: { values: Array(count).fill({ stringValue: 's' }) } },
  },
  updateTime: new Date(at).toISOString(),
})

test('one account saving every second cannot flood GitHub', async () => {
  const docs: Record<string, object> = {}
  const t = setup(docs)
  const seconds = 100
  for (let i = 0; i < seconds; i++) {
    t.clock.now = NOW + i * 1000
    docs['profile_stacks/alice'] = shared(t.clock.now)
    docs['skills/a'] = record('public', 'pending', t.clock.now)
    await t.post({ kind: 'stack' })
    await t.post({ kind: 'skill', id: 'a' })
  }
  assert.equal(t.started.length, (seconds * 1000) / ACCOUNT_GAP_MS)
  // The site's last retry falls after the gap, so a second post gets through.
  assert.ok(TRY_AFTER_MS.reduce((a, b) => a + b) > ACCOUNT_GAP_MS)
})

test('one account cannot use up the starts of everyone else', async () => {
  const docs: Record<string, object> = {}
  const t = setup(docs)
  const save = (uid: string) => {
    docs[`profile_stacks/${uid}`] = shared(t.clock.now)
    return t.post({ kind: 'stack' }, jwt(uid))
  }
  for (let i = 0; i < 100; i++) {
    t.clock.now = NOW + i * 30_000
    await save('alice')
  }
  assert.equal(t.started.length, ACCOUNT_HOURLY_STARTS)
  assert.equal((await save('alice')).status, 429)
  assert.equal((await save('bob')).woken, true)
  // An hour after her first starts, Alice has room again.
  t.clock.now = NOW + 60 * 60 * 1000
  assert.equal((await save('alice')).woken, true)
})

test('many accounts together stay under the hourly cap; a freeze still starts', async () => {
  const docs: Record<string, object> = { 'admins/boss': { updateTime: 'x' } }
  const t = setup(docs)
  let refused = 0
  for (let i = 0; i < HOURLY_STARTS * 3; i++) {
    docs[`profile_stacks/u${i}`] = shared()
    if ((await t.post({ kind: 'stack' }, jwt(`u${i}`))).status === 429)
      refused++
  }
  assert.equal(t.started.length, HOURLY_STARTS)
  assert.equal(refused, HOURLY_STARTS * 2)
  assert.equal((await t.post({ kind: 'freeze' }, jwt('boss'))).woken, true)
  t.clock.now += 60 * 60 * 1000
  docs['profile_stacks/late'] = shared(t.clock.now)
  assert.equal((await t.post({ kind: 'stack' }, jwt('late'))).woken, true)
})

test('a new public stack name starts the check, for its owner only', async () => {
  const doc = shared()
  const t = setup({ 'profile_stacks/alice': doc })
  assert.equal((await t.post({ kind: 'stack' })).woken, true)
  assert.equal((await t.post({ kind: 'stack' })).woken, false)
  // Someone else's sign-in reads their own record, never Alice's.
  assert.equal((await t.post({ kind: 'stack' }, jwt('bob'))).woken, false)
  assert.equal((await t.post({ kind: 'stack' }, 'junk')).status, 401)
  assert.equal(
    (await t.post({ kind: 'stack' }, jwt('alice', false))).status,
    403,
  )
  assert.deepEqual(t.started, ['safety-review.yml/dispatches'])
  for (const none of [shared(NOW - FRESH_MS), shared(NOW - 1000, 0)]) {
    const quiet = setup({ 'profile_stacks/alice': none })
    assert.equal((await quiet.post({ kind: 'stack' })).woken, false)
    assert.deepEqual(quiet.started, [])
  }
})

test('the site tries a failed start twice more, then leaves it to the timer', async () => {
  const run = async (results: (boolean | Error)[]) => {
    const waits: number[] = []
    let tries = 0
    const ok = await tryAFewTimes(
      async () => {
        const result = results[tries++]
        if (result instanceof Error) throw result
        return result
      },
      async (ms) => void waits.push(ms),
    )
    return { ok, tries, waits }
  }
  assert.deepEqual(await run([true]), { ok: true, tries: 1, waits: [] })
  assert.deepEqual(await run([new Error('offline'), true]), {
    ok: true,
    tries: 2,
    waits: [5000],
  })
  assert.deepEqual(await run([false, false, false]), {
    ok: false,
    tries: 3,
    waits: [5000, 30000],
  })
})

/** The report form's hourly count, which changes only with a real request. */
const POOL = 'content_report_rate_limits/anonymous_intimate'
function removals(options: { runs?: string[]; github?: number } = {}) {
  const docs: Record<string, object | null> = {
    [POOL]: { updateTime: new Date(NOW - 1000).toISOString() },
  }
  const asked: { url: string; auth?: string; body?: unknown }[] = []
  const wake = createWake({
    now: () => NOW,
    fetcher: async (url, init) => {
      const auth = (init?.headers as Record<string, string>).Authorization
      asked.push({ url, auth, body: init?.body && JSON.parse(`${init.body}`) })
      if (url.endsWith('/dispatches'))
        return new Response(null, { status: options.github ?? 204 })
      if (url.startsWith('https://api.github.com/'))
        return Response.json({
          workflow_runs: (options.runs ?? []).map((from) => ({
            display_title: `Removal requests (${from})`,
          })),
        })
      const doc = docs[new URL(url).pathname.split('/documents/')[1]]
      return Response.json(doc ?? {}, {
        status: doc ? 200 : doc === null ? 403 : 404,
      })
    },
  })
  const post = async (token?: string) => {
    const response = await wake(
      new Request(`https://connector.test${WAKE_PATH}`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: '{"kind":"removal"}',
      }),
      { ...env, GITHUB_PRIVATE_REPO: 'o/private' },
    )
    const { woken } = (await response.json()) as { woken: boolean }
    return [response.status, woken]
  }
  const starts = () => asked.filter(({ url }) => url.endsWith('/dispatches'))
  return { docs, asked, post, starts }
}

test('a removal request sent signed out starts the private check once', async () => {
  const t = removals()
  assert.deepEqual(await t.post(), [200, true])
  assert.deepEqual(await t.post(), [200, false])
  assert.equal(t.starts().length, 1)
  assert.match(
    t.starts()[0].url,
    /\/repos\/o\/private\/.*removal-requests\.yml/,
  )
  assert.deepEqual(t.starts()[0].body, {
    ref: 'main',
    inputs: { from: 'form' },
  })
  // Firestore is read as a visitor, and never sees the GitHub token.
  assert.equal(t.asked[0].auth, undefined)
})

test('a signed-in sender is checked by their own count', async () => {
  const t = removals()
  assert.deepEqual(await t.post(jwt('alice')), [200, false])
  t.docs['content_report_rate_limits/alice_intimate'] = t.docs[POOL]
  assert.deepEqual(await t.post(jwt('alice')), [200, true])
  assert.deepEqual(await t.post('junk'), [401, false])
})

test('without a fresh request nothing reaches GitHub', async () => {
  for (const doc of [
    undefined,
    null,
    { updateTime: new Date(NOW - FRESH_MS).toISOString() },
  ]) {
    const t = removals()
    if (doc === undefined) delete t.docs[POOL]
    else t.docs[POOL] = doc
    assert.equal((await t.post())[1], false)
    assert.ok(t.asked.every(({ url }) => !url.includes('api.github.com')))
  }
})

test('a flood of requests stops at the daily cap; timer runs do not count', async () => {
  const form = Array<string>(REMOVAL_STARTS_A_DAY).fill('form')
  const full = removals({ runs: form })
  assert.deepEqual(await full.post(), [200, false])
  assert.equal(full.starts().length, 0)
  const room = removals({ runs: [...form.slice(1), 'timer', 'hand', 'timer'] })
  assert.deepEqual(await room.post(), [200, true])
})

test('removal starts GitHub refuses are tried again, but never without limit', async () => {
  const t = removals({ github: 403 })
  const original = console.error
  console.error = () => {}
  try {
    for (let i = 0; i < 20; i++)
      assert.deepEqual(
        await t.post(),
        i < REMOVAL_TRIES ? [502, false] : [200, false],
      )
    assert.equal(t.starts().length, REMOVAL_TRIES)
    for (let i = 0; i < 100; i++) {
      t.docs[POOL] = { updateTime: new Date(NOW - 2000 - i).toISOString() }
      for (let call = 0; call < 5; call++) await t.post()
    }
  } finally {
    console.error = original
  }
  assert.equal(t.starts().length, REMOVAL_HOURLY_TRIES)
})
