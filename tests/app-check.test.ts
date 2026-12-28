import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appCheckPlan } from '../src/lib/appCheck'
import {
  appCheckToken,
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
