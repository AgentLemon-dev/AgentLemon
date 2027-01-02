const HOSTS = new Set(['agentlemon.dev', 'agentlemon.web.app'])
const ACTION = 'new-member'
const MAX_BODY = 2300

export interface HumanCheckEnv {
  TURNSTILE_SECRET_KEY?: string
  BOT_CHECK_KEY?: string
}

async function readInput(request: Request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json'))
    return null
  if (Number(request.headers.get('Content-Length')) > MAX_BODY) return null
  const reader = request.body?.getReader()
  if (!reader) return null
  const bytes = new Uint8Array(MAX_BODY)
  let size = 0
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    if (size + chunk.value.length > MAX_BODY) {
      void reader.cancel().catch(() => {})
      return null
    }
    bytes.set(chunk.value, size)
    size += chunk.value.length
  }
  const { uid, token } = JSON.parse(
    new TextDecoder().decode(bytes.subarray(0, size)),
  )
  if (
    typeof uid !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(uid) ||
    typeof token !== 'string' ||
    !/^[!-~]{1,2048}$/.test(token)
  )
    return null
  return { uid, token }
}

export async function humanCheck(
  request: Request,
  env: HumanCheckEnv,
  verify = fetch,
) {
  const origin = request.headers.get('Origin') ?? ''
  const hostname = origin.slice('https://'.length)
  if (!HOSTS.has(hostname) || origin !== `https://${hostname}`)
    return new Response(null, { status: 403, headers: { Vary: 'Origin' } })

  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  }
  const json = (status: number, data: object) =>
    Response.json(data, { status, headers })
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...headers,
        'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    })
  }
  if (request.method !== 'POST') return json(405, { error: 'method' })
  if (!env.TURNSTILE_SECRET_KEY || !env.BOT_CHECK_KEY)
    return json(503, { error: 'not set up' })

  const input = await readInput(request).catch(() => null)
  if (!input) return json(400, { error: 'invalid request' })
  try {
    const response = await verify(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        body: new URLSearchParams({
          secret: env.TURNSTILE_SECRET_KEY,
          response: input.token,
        }),
        redirect: 'manual',
        signal: AbortSignal.timeout(3500),
      },
    )
    const result = (await response.json()) as {
      success?: boolean
      hostname?: string
      action?: string
      'error-codes'?: string[]
    }
    // Tells a wrong key in the Worker apart from a person who did not pass.
    if (result['error-codes']?.some((code) => code.endsWith('-input-secret')))
      return json(503, { error: 'secret refused' })
    if (response.status >= 500) return json(503, { error: 'check unavailable' })
    if (
      !response.ok ||
      result.success !== true ||
      result.hostname !== hostname ||
      result.action !== ACTION
    )
      return json(403, { error: 'check failed' })
  } catch {
    return json(503, { error: 'check unavailable' })
  }

  const expires = Date.now() + 600_000
  const bytes = new TextEncoder().encode(
    `${env.BOT_CHECK_KEY}:${input.uid}:${expires}`,
  )
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const pass = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  )
    .join('')
    .toUpperCase()
  return json(200, { expires, pass })
}
