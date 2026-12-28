import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appCheckPlan, boundedProvider } from '../src/lib/appCheck'
import {
  appCheckToken,
  resetAppCheckWarnings,
  configureAppCheck,
} from '../packages/connector/src/appCheck'
import { firestore } from '../packages/connector/src/firebase'

test('the site starts App Check only with a site key, never in practice mode', () => {
  assert.equal(appCheckPlan(undefined, false), 'off')
  assert.equal(appCheckPlan('  ', false), 'off')
  assert.equal(appCheckPlan('key', false), 'on')
  assert.equal(appCheckPlan('key', true), 'off')
})

const ENV = {
  APPCHECK_DEBUG_TOKEN: 'debug-secret',
  FIREBASE_APP_ID: '1:1:web:abc',
  FIREBASE_TOKEN_API_KEY: 'api-key',
}

function exchanger(ttl = '3600s') {
  const calls: { url: string; body: string }[] = []
  const fetcher = async (url: string, init?: RequestInit) => {
    calls.push({ url, body: String(init?.body) })
    return Response.json({ token: `token-${calls.length}`, ttl })
  }
  return { calls, fetcher }
}

test('the connector sends nothing extra until the secret is set', async () => {
  configureAppCheck({}, 'p')
  const { calls, fetcher } = exchanger()
  assert.equal(await appCheckToken(fetcher), undefined)
  assert.equal(calls.length, 0)
})

test('the connector trades its debug token once and reuses the result', async () => {
  configureAppCheck(ENV, 'proj')
  const { calls, fetcher } = exchanger()
  const [a, b] = await Promise.all([
    appCheckToken(fetcher, 1000),
    appCheckToken(fetcher, 1000),
  ])
  assert.equal(a, 'token-1')
  assert.equal(b, 'token-1')
  assert.equal(await appCheckToken(fetcher, 2000), 'token-1')
  assert.equal(calls.length, 1)
  assert.match(
    calls[0].url,
    /^https:\/\/firebaseappcheck\.googleapis\.com\/v1\/projects\/proj\/apps\/1:1:web:abc:exchangeDebugToken\?key=api-key$/,
  )
  assert.deepEqual(JSON.parse(calls[0].body), { debugToken: 'debug-secret' })
  // After the lifetime (minus 5 minutes) it asks again.
  assert.equal(await appCheckToken(fetcher, 1000 + 3600_000), 'token-2')
})

test('a failed exchange sends the request without a token', async () => {
  configureAppCheck({ ...ENV, APPCHECK_DEBUG_TOKEN: 'other' }, 'proj')
  const fetcher = async () => new Response('no', { status: 403 })
  assert.equal(await appCheckToken(fetcher), undefined)
})

test('Firestore calls carry X-Firebase-AppCheck only when configured', async () => {
  const seen: Record<string, string>[] = []
  const fetcher = async (url: string, init?: RequestInit) => {
    if (url.includes('firebaseappcheck'))
      return Response.json({ token: 'tok', ttl: '3600s' })
    seen.push(init?.headers as Record<string, string>)
    return Response.json({ name: 'x', fields: {}, updateTime: 't' })
  }
  configureAppCheck({}, 'proj')
  await firestore(fetcher, 'id-token', 'proj').get('a/b')
  assert.equal(seen[0]['X-Firebase-AppCheck'], undefined)
  configureAppCheck({ ...ENV, APPCHECK_DEBUG_TOKEN: 'third' }, 'proj')
  await firestore(fetcher, 'id-token', 'proj').get('a/b')
  assert.equal(seen[1]['X-Firebase-AppCheck'], 'tok')
  assert.equal(seen[1].Authorization, 'Bearer id-token')
  configureAppCheck({}, 'proj')
})

test('a refused exchange is remembered for a minute, then retried', async () => {
  configureAppCheck({ ...ENV, APPCHECK_DEBUG_TOKEN: 'fourth' }, 'proj')
  let calls = 0
  const fetcher = async () => {
    calls++
    return new Response('{}', { status: 403 })
  }
  const warn = console.warn
  const warnings: string[] = []
  console.warn = (message: string) => warnings.push(message)
  try {
    for (let i = 0; i < 3; i++) await appCheckToken(fetcher, 1000)
    assert.equal(calls, 1)
    assert.equal(warnings.length, 1)
    assert.match(warnings[0], /HTTP 403/)
    await appCheckToken(fetcher, 1000 + 60_001)
    assert.equal(calls, 2)
  } finally {
    console.warn = warn
    configureAppCheck({}, 'proj')
  }
})

test('the site gives up on a hanging bot check and then skips it for a minute', async () => {
  let clock = 0
  let calls = 0
  const hanging = {
    initialize() {},
    getToken: () => {
      calls++
      return new Promise<never>(() => {})
    },
  }
  const provider = boundedProvider(hanging, {
    wait: 20,
    retryAfter: 1000,
    now: () => clock,
  })
  await assert.rejects(provider.getToken(), /timed out/)
  await assert.rejects(provider.getToken(), /skipped/)
  assert.equal(calls, 1)
  clock = 2000
  await assert.rejects(provider.getToken(), /timed out/)
  assert.equal(calls, 2)
  const working = boundedProvider(
    { initialize() {}, getToken: async () => ({ token: 't' }) },
    { wait: 20 },
  )
  assert.deepEqual(await working.getToken(), { token: 't' })
})

test('practice mode keeps App Check off unless a test asks for it', () => {
  assert.equal(appCheckPlan('key', true, true), 'on')
  assert.equal(appCheckPlan('key', true, false), 'off')
  assert.equal(appCheckPlan(undefined, true, true), 'off')
})

test('the connector logs when it gets a token and when its secret is missing, never the token', async () => {
  const lines: string[] = []
  const log = console.log
  const warn = console.warn
  console.log = (m: string) => lines.push(String(m))
  console.warn = (m: string) => lines.push(String(m))
  try {
    resetAppCheckWarnings()
    configureAppCheck(
      { FIREBASE_APP_ID: 'x', APPCHECK_DEBUG_TOKEN: 'debug-secret-2' },
      'proj',
    )
    configureAppCheck({ FIREBASE_APP_ID: 'x' }, 'proj')
    const missing = lines.filter((l) => /App Check is off/.test(l))
    assert.equal(missing.length, 1, 'logged once')
    assert.match(missing[0], /Not set: FIREBASE_TOKEN_API_KEY\./)
    configureAppCheck(
      { ...ENV, APPCHECK_DEBUG_TOKEN: 'debug-secret-3' },
      'proj',
    )
    const { fetcher } = exchanger()
    assert.equal(await appCheckToken(fetcher, 5000), 'token-1')
    assert.ok(lines.some((l) => /token obtained/.test(l)))
    assert.ok(
      !lines.join('\n').match(/token-1|debug-secret/),
      'no secret in the log',
    )
  } finally {
    console.log = log
    console.warn = warn
    configureAppCheck({}, 'proj')
  }
})
