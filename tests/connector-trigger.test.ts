import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  triggerExport,
  triggerRemovalTimer,
  triggerReviews,
  type ExportTriggerEnv,
} from '../packages/connector/src/exportTrigger'

const TOKEN = 'ghp_test_token_value_that_must_never_be_logged'
const URL_OF_CI =
  'https://api.github.com/repos/AgentLemon-dev/AgentLemon/actions/workflows/ci.yml/dispatches'
const env: ExportTriggerEnv = {
  GITHUB_DISPATCH_TOKEN: TOKEN,
  GITHUB_REPO: 'AgentLemon-dev/AgentLemon',
}

interface Call {
  url: string
  init: RequestInit
}

/** Runs fn with console.error captured, and returns every line written. */
async function captureErrors(fn: () => Promise<void>) {
  const lines: string[] = []
  const original = console.error
  console.error = (...args: unknown[]) => {
    lines.push(args.map(String).join(' '))
  }
  try {
    await fn()
  } finally {
    console.error = original
  }
  return lines
}

function recorder(respond: () => Response | Promise<Response>) {
  const calls: Call[] = []
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ url, init: init ?? {} })
    return respond()
  }
  return { calls, fetcher }
}

test('export trigger without a token makes no request and stays quiet', async () => {
  for (const token of [undefined, '']) {
    const { calls, fetcher } = recorder(
      () => new Response(null, { status: 204 }),
    )
    const lines = await captureErrors(() =>
      triggerExport({ ...env, GITHUB_DISPATCH_TOKEN: token }, fetcher),
    )
    assert.equal(calls.length, 0)
    assert.deepEqual(lines, [])
  }
})

test('export trigger sends exactly one workflow_dispatch POST', async () => {
  const { calls, fetcher } = recorder(() => new Response(null, { status: 204 }))
  const lines = await captureErrors(() => triggerExport(env, fetcher))

  assert.deepEqual(lines, [])
  assert.equal(calls.length, 1)
  const [{ url, init }] = calls
  assert.equal(url, URL_OF_CI)
  assert.equal(init.method, 'POST')
  assert.equal(init.redirect, 'manual')
  assert.deepEqual(JSON.parse(String(init.body)), {
    ref: 'main',
    inputs: { scheduled: 'true' },
  })
  const headers = init.headers as Record<string, string>
  assert.equal(headers.Authorization, `Bearer ${TOKEN}`)
  assert.equal(headers.Accept, 'application/vnd.github+json')
  assert.equal(headers['X-GitHub-Api-Version'], '2022-11-28')
  assert.equal(headers['User-Agent'], 'agentlemon-connector')
})

test('export trigger logs only the status code when GitHub refuses', async () => {
  for (const status of [403, 500]) {
    const { calls, fetcher } = recorder(
      () => new Response(`secret body ${TOKEN}`, { status }),
    )
    const lines = await captureErrors(() => triggerExport(env, fetcher))
    assert.equal(calls.length, 1)
    assert.deepEqual(lines, [
      `Trigger failed for ci.yml: GitHub returned ${status}`,
    ])
  }
})

test('review trigger dispatches both safety workflows on main with no inputs', async () => {
  const { calls, fetcher } = recorder(() => new Response(null, { status: 204 }))
  const lines = await captureErrors(() => triggerReviews(env, fetcher))
  assert.deepEqual(lines, [])
  assert.deepEqual(
    calls.map((c) => c.url.split('/workflows/')[1]),
    ['safety-review.yml/dispatches', 'safety-watch.yml/dispatches'],
  )
  for (const { init } of calls)
    assert.deepEqual(JSON.parse(String(init.body)), { ref: 'main' })
})

test('export trigger never logs the token, even when the request throws', async () => {
  const lines = await captureErrors(() =>
    triggerExport(env, async () => {
      throw new Error(`connect failed for Bearer ${TOKEN}`)
    }),
  )
  assert.equal(lines.length, 1)
  assert.ok(!lines[0].includes(TOKEN))
})

test('export trigger refuses a malformed repository without calling out', async () => {
  for (const GITHUB_REPO of [
    undefined,
    '',
    'no-slash',
    'a/b/../../c',
    'a/b?x=1',
  ]) {
    const { calls, fetcher } = recorder(
      () => new Response(null, { status: 204 }),
    )
    const lines = await captureErrors(() =>
      triggerExport({ ...env, GITHUB_REPO }, fetcher),
    )
    assert.equal(calls.length, 0, String(GITHUB_REPO))
    assert.equal(lines.length, 1)
    assert.ok(!lines[0].includes(TOKEN))
  }
})

test('worker.ts exports only the default handler, with fetch and scheduled', async () => {
  const source = await readFile('packages/connector/src/worker.ts', 'utf8')
  assert.deepEqual(source.match(/^export .*/gm), ['export default {'])

  const module = await import('../packages/connector/src/worker')
  assert.deepEqual(Object.keys(module), ['default'])
  assert.equal(typeof module.default.fetch, 'function')
  assert.equal(typeof module.default.scheduled, 'function')
})

test('the scheduled handler runs the trigger through the Worker runtime hooks', async () => {
  const { default: worker } = await import('../packages/connector/src/worker')
  const calls: Call[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init: init ?? {} })
    return new Response(null, { status: 204 })
  }) as typeof fetch
  try {
    const pending: Promise<unknown>[] = []
    const ctx = {
      waitUntil: (promise: Promise<unknown>) => void pending.push(promise),
    } as unknown as ExecutionContext
    const controller = {} as ScheduledController

    // No token: nothing is sent.
    worker.scheduled(controller, { GITHUB_REPO: env.GITHUB_REPO }, ctx)
    await Promise.all(pending)
    assert.equal(calls.length, 0)

    worker.scheduled(controller, env, ctx)
    await Promise.all(pending)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, URL_OF_CI)

    // The five-minute cron starts the review and the reports watch, not CI.
    // Every tenth minute it also starts the freeze job and the read alert.
    for (const [minute, extra] of [
      [35, []],
      [40, ['account-freeze.yml/dispatches', 'abuse-watch.yml/dispatches']],
    ] as const) {
      calls.length = 0
      worker.scheduled(
        {
          cron: '*/5 * * * *',
          scheduledTime: Date.UTC(2026, 11, 17, 16, minute),
        } as ScheduledController,
        env,
        ctx,
      )
      await Promise.all(pending)
      assert.deepEqual(
        calls.map((c) => c.url.split('/workflows/')[1]),
        [
          'safety-review.yml/dispatches',
          'safety-watch.yml/dispatches',
          ...extra,
        ],
      )
    }

    // On the hour and half hour it also starts account deletions, for real
    // (the workflow defaults to a dry run) and never with the sweep.
    for (const minute of [0, 30]) {
      calls.length = 0
      worker.scheduled(
        {
          cron: '*/5 * * * *',
          scheduledTime: Date.UTC(2026, 11, 17, 16, minute),
        } as ScheduledController,
        env,
        ctx,
      )
      await Promise.all(pending)
      assert.deepEqual(
        calls.map((c) => c.url.split('/workflows/')[1]),
        [
          'safety-review.yml/dispatches',
          'safety-watch.yml/dispatches',
          'account-deletion.yml/dispatches',
          'enterprise-verification.yml/dispatches',
          'account-freeze.yml/dispatches',
          'abuse-watch.yml/dispatches',
        ],
      )
      assert.deepEqual(JSON.parse(String(calls[2].init.body)), {
        ref: 'main',
        inputs: { dry_run: 'false', sweep: 'false' },
      })
    }

    // Every third hour, on the hour, the private repository checks for
    // removal requests.
    const removals = async (hour: number, minute: number) => {
      calls.length = 0
      worker.scheduled(
        {
          cron: '*/5 * * * *',
          scheduledTime: Date.UTC(2026, 11, 17, hour, minute),
        } as ScheduledController,
        { ...env, GITHUB_PRIVATE_REPO: 'o/private' },
        ctx,
      )
      await Promise.all(pending)
      return calls.filter((c) => c.url.includes('/o/private/'))
    }
    const day = []
    for (let hour = 0; hour < 24; hour++)
      if ((await removals(hour, 0)).length) day.push(hour)
    assert.deepEqual(day, [0, 3, 6, 9, 12, 15, 18, 21])
    assert.equal((await removals(3, 5)).length, 0)
    const [check] = await removals(3, 0)
    assert.match(check.url, /\/workflows\/removal-requests\.yml\/dispatches$/)
    assert.deepEqual(JSON.parse(String(check.init.body)), {
      ref: 'main',
      inputs: { from: 'timer' },
    })
  } finally {
    globalThis.fetch = original
  }
})

test('the removal request timer tries three times', async () => {
  const run = async (answers: number[]) => {
    const waits: number[] = []
    let ok = false
    const { calls, fetcher } = recorder(
      () => new Response(null, { status: answers.shift() }),
    )
    await captureErrors(async () => {
      ok = await triggerRemovalTimer(
        { ...env, GITHUB_PRIVATE_REPO: 'o/private' },
        fetcher,
        async (ms) => void waits.push(ms),
      )
    })
    return { ok, tries: calls.length, waits }
  }
  assert.deepEqual(await run([204]), { ok: true, tries: 1, waits: [] })
  assert.deepEqual(await run([500, 204]), {
    ok: true,
    tries: 2,
    waits: [20_000],
  })
  assert.deepEqual(await run([500, 500, 500]), {
    ok: false,
    tries: 3,
    waits: [20_000, 60_000],
  })
})

test('wrangler.toml has the two crons and no bindings', async () => {
  const config = await readFile('packages/connector/wrangler.toml', 'utf8')
  const settings = config
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n')

  assert.deepEqual(settings.match(/crons\s*=.*/g), [
    'crons = ["17 * * * *", "*/5 * * * *"]',
  ])
  assert.match(settings, /^\[triggers\]$/m)
  assert.match(settings, /^GITHUB_REPO = "AgentLemon-dev\/AgentLemon"$/m)

  // Only these tables may exist. Any binding needs its own table or array.
  assert.deepEqual(settings.match(/^\[.*\]$/gm), [
    '[vars]',
    '[triggers]',
    '[observability]',
  ])
  const vars = settings.split('[vars]')[1].split('[triggers]')[0]
  assert.deepEqual(
    vars
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
    [
      'GITHUB_REPO = "AgentLemon-dev/AgentLemon"',
      'GITHUB_PRIVATE_REPO = "AgentLemon-dev/AgentLemon-backups"',
    ],
  )
  // A token must never be committed.
  assert.doesNotMatch(settings, /GITHUB_DISPATCH_TOKEN|ghp_|github_pat_/)
  assert.doesNotMatch(
    settings,
    /durable_objects|kv_namespaces|d1_databases|r2_buckets|queues|services|ai\b|vectorize|hyperdrive|analytics_engine|browser|send_email|mtls|dispatch_namespaces/,
  )
})

test('ci.yml: the connector dispatch behaves as a schedule run, a manual run does not', async () => {
  const ci = (await readFile('.github/workflows/ci.yml', 'utf8')).replace(
    /\r\n/g,
    '\n',
  )

  // The dispatch input exists, off by default.
  assert.match(
    ci,
    /workflow_dispatch:\n {4}inputs:\n {6}scheduled:\n(?: {8}.*\n)*? {8}type: boolean\n {8}default: false\n/,
  )

  // A scheduled dispatch must never cancel a deploy in flight.
  assert.match(
    ci,
    /^ {2}cancel-in-progress: \$\{\{ github\.event_name != 'schedule' && !inputs\.scheduled \}\}$/m,
  )

  // Exports queue apart from builds, so a push cannot cancel an export in flight.
  assert.match(
    ci,
    /^ {2}group: ci-\$\{\{ github\.ref \}\}-\$\{\{ \(github\.event_name == 'schedule' \|\| inputs\.scheduled\) && 'export' \|\| 'build' \}\}$/m,
  )

  // The condition is defined once for steps (the concurrency group cannot read
  // env), and no step tests the event name itself.
  const lines = ci.split('\n')
  const eventTests = lines.filter(
    (line) =>
      /github\.event_name == 'schedule'/.test(line) &&
      !line.trimStart().startsWith('group:'),
  )
  assert.deepEqual(eventTests, [
    "      EXPORT_RUN_IS_SCHEDULED: ${{ github.event_name == 'schedule' || inputs.scheduled }}",
  ])
  assert.ok(ci.includes("env.EXPORT_RUN_IS_SCHEDULED == 'true'"))
})

test('ci.yml: only a rebuild of a commit that passed every check skips the checks', async () => {
  const ci = (await readFile('.github/workflows/ci.yml', 'utf8')).replace(
    /\r\n/g,
    '\n',
  )
  const steps = ci.split(/\n {6}- /).slice(1)
  const at = (text: string) => {
    const index = steps.findIndex((step) => step.startsWith(text))
    assert.notEqual(index, -1, text)
    return index
  }
  const lookup = steps[at('name: Look for a passed check of this exact commit')]
  assert.match(
    lookup,
    /if: github\.ref == 'refs\/heads\/main' && env\.EXPORT_RUN_IS_SCHEDULED == 'true'\n/,
  )
  // The exact commit only: a fallback key would accept another commit's pass.
  assert.match(lookup, /key: tests-passed-\$\{\{ github\.sha \}\}\n/)
  assert.doesNotMatch(lookup, /restore-keys/)

  const save = at('name: Save the note for later rebuilds')
  const checks = [
    'name: Lint',
    'name: Check formatting',
    'name: Build',
    'name: Test\n',
    'name: Check standalone package',
    'name: Test Firestore rules',
  ].map(at)
  for (const index of checks) {
    assert.match(
      steps[index],
      /\n {8}if: steps\.tested\.outputs\.cache-hit != 'true'\n/,
    )
    // A failed check stops the job before the note is written.
    assert.doesNotMatch(steps[index], /continue-on-error|always\(\)/)
    assert.ok(index < save)
  }
  assert.match(steps[save], /if: github\.ref == 'refs\/heads\/main' &&/)
  // Nothing that publishes depends on the skip.
  for (const step of steps.slice(save + 1))
    assert.doesNotMatch(step, /steps\.tested/)
})
