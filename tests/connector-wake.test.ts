import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createConnector } from '../packages/connector/src/connector'
import { createWake, FRESH_MS, WAKE_PATH } from '../packages/connector/src/wake'
import { runUntilClear, type Summary } from '../scripts/safetyReview'
import { tryAFewTimes } from '../src/services/wakeJobs'

const NOW = Date.UTC(2026, 11, 30, 12)
const env = {
  GITHUB_DISPATCH_TOKEN: 'ghp_never_logged',
  GITHUB_REPO: 'AgentLemon-dev/AgentLemon',
}
const jwt = (sub: string) =>
  `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`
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
  const started: string[] = []
  const reads: string[] = []
  const wake = createWake({
    now: () => NOW,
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
  return { started, reads, post, handle }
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

test('only an admin starts the freeze job', async () => {
  const t = setup({ 'admins/boss': { updateTime: 'x' }, 'admins/eve': null })
  assert.equal((await t.post({ kind: 'freeze' }, jwt('boss'))).woken, true)
  for (const token of [jwt('alice'), jwt('eve'), jwt('a/b'), 'junk'])
    assert.equal((await t.post({ kind: 'freeze' }, token)).status, 403)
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
    { rejected: 1 },
  ])
  assert.equal(cleared.count, 3)
  assert.deepEqual(cleared.total, summary({ approved: 4, rejected: 1 }))
  // A new item went public: finish now so the catalog rebuild starts.
  assert.equal(
    (await run([{ waiting: 2 }, { published: 1, waiting: 2 }])).count,
    2,
  )
  // Out of quota for the day: give up before the next timed run.
  assert.equal((await run([{ waiting: 1 }])).count, 4)
})

test('a new public stack name starts the check, for its owner only', async () => {
  const doc = record('', '')
  const t = setup({ 'profile_stacks/alice': doc })
  assert.equal((await t.post({ kind: 'stack' })).woken, true)
  assert.equal((await t.post({ kind: 'stack' })).woken, false)
  // Someone else's sign-in reads their own record, never Alice's.
  assert.equal((await t.post({ kind: 'stack' }, jwt('bob'))).woken, false)
  assert.equal((await t.post({ kind: 'stack' }, 'junk')).status, 403)
  assert.deepEqual(t.started, ['safety-review.yml/dispatches'])
  const old = setup({ 'profile_stacks/alice': record('', '', NOW - FRESH_MS) })
  assert.equal((await old.post({ kind: 'stack' })).woken, false)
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
