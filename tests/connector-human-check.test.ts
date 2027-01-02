import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { humanCheck } from '../packages/connector/src/humanCheck'
import worker from '../packages/connector/src/worker'

const origin = 'https://agentlemon.dev'
const env = {
  BOT_CHECK_KEY: 'practice-only',
  TURNSTILE_SECRET_KEY: 'practice-secret',
}
const uid = 'fern-sample'
const token = 'practice-token'
const input = (from = origin, body = { uid, token }) =>
  new Request('https://connector.example.invalid/human-check', {
    method: 'POST',
    headers: { Origin: from, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
const verified = {
  success: true,
  hostname: 'agentlemon.dev',
  action: 'new-member',
}

test('the Worker issues a ten-minute proof and sends only the required data to Turnstile', async () => {
  const start = Date.now()
  const reply = await humanCheck(input(), env, async (_url, init) => {
    assert.deepEqual(Object.fromEntries(init?.body as URLSearchParams), {
      secret: env.TURNSTILE_SECRET_KEY,
      response: token,
    })
    assert.equal(init?.redirect, 'manual')
    return Response.json(verified)
  })
  assert.equal(reply.status, 200)
  assert.equal(reply.headers.get('Access-Control-Allow-Origin'), origin)
  assert.equal(reply.headers.get('Cache-Control'), 'no-store')
  const { expires, pass } = await reply.json()
  assert.ok(expires >= start + 600_000 && expires <= Date.now() + 600_000)
  assert.equal(
    pass,
    createHash('sha256')
      .update(`${env.BOT_CHECK_KEY}:${uid}:${expires}`)
      .digest('hex')
      .toUpperCase(),
  )
})

test('an unapproved origin or malformed input never reaches Turnstile', async () => {
  let calls = 0
  const verify = async () => {
    calls++
    return Response.json(verified)
  }
  assert.equal(
    (await humanCheck(input('https://example.invalid'), env, verify)).status,
    403,
  )
  assert.equal(
    (
      await humanCheck(
        input(origin, { uid: 'fern/sample', token }),
        env,
        verify,
      )
    ).status,
    400,
  )
  assert.equal(
    (
      await humanCheck(
        input(origin, { uid, token: 'x'.repeat(2400) }),
        env,
        verify,
      )
    ).status,
    400,
  )
  assert.equal(calls, 0)
})

test('Turnstile must accept this hostname, action and unused token', async () => {
  for (const result of [
    { ...verified, hostname: 'elsewhere.example.invalid' },
    { ...verified, action: 'other' },
    { success: false, 'error-codes': ['timeout-or-duplicate'] },
  ]) {
    assert.equal(
      (await humanCheck(input(), env, async () => Response.json(result)))
        .status,
      403,
    )
  }
})

test('a secret Turnstile refuses is told apart from a failed check', async () => {
  for (const status of [200, 400]) {
    const reply = await humanCheck(input(), env, async () =>
      Response.json(
        { success: false, 'error-codes': ['invalid-input-secret'] },
        { status },
      ),
    )
    assert.equal(reply.status, 503)
    assert.deepEqual(await reply.json(), { error: 'secret refused' })
  }
})

test('missing secrets, outage and timeout produce a clean response', async () => {
  for (const partial of [
    { BOT_CHECK_KEY: 'practice' },
    { TURNSTILE_SECRET_KEY: 'practice' },
  ]) {
    const reply = await humanCheck(input(), partial)
    assert.equal(reply.status, 503)
    assert.deepEqual(await reply.json(), { error: 'not set up' })
  }
  assert.equal(
    (
      await humanCheck(
        input(),
        env,
        async () => new Response(null, { status: 503 }),
      )
    ).status,
    503,
  )
  assert.equal(
    (
      await humanCheck(
        input(),
        env,
        async (_url, init) =>
          new Promise((_, reject) => {
            const keepAlive = setTimeout(reject, 4500)
            init?.signal?.addEventListener(
              'abort',
              () => {
                clearTimeout(keepAlive)
                reject(init.signal?.reason)
              },
              { once: true },
            )
          }),
      )
    ).status,
    503,
  )
})

test('bot-check secrets do not change the connector entry points', async () => {
  for (const path of ['/mcp', '/account/mcp', '/wake']) {
    const req = () =>
      new Request(`https://connector.example.invalid${path}`, {
        method: path === '/wake' ? 'POST' : 'GET',
      })
    const before = await worker.fetch(req(), {})
    const after = await worker.fetch(req(), env)
    assert.deepEqual([...after.headers], [...before.headers])
    assert.equal(after.status, before.status)
    assert.equal(await after.text(), await before.text())
  }
})
