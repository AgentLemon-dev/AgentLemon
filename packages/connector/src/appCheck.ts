import type { Fetch } from './firebase'

/**
 * App Check for the connector (docs/ABUSE_PROTECTION.md). The Worker has no
 * browser to attest, so it holds one secret debug token that the owner
 * registers in the Firebase console, trades it for a short-lived App Check
 * token, and sends that with every Firestore request it makes for a user.
 * Nothing changes until APPCHECK_DEBUG_TOKEN is set as a Worker secret; without
 * it requests go out exactly as before.
 */
interface Config {
  debugToken: string
  appId: string
  apiKey: string
  project: string
}

let config: Config | null = null
let cached: { token: string; expires: number } | undefined
let pending: Promise<string | undefined> | undefined
let failedUntil = 0
let warnedMissing = false

/** After a refused exchange, wait this long before asking Google again. */
export const RETRY_AFTER_MS = 60_000

/** Tests only: allow the once-per-start warning to be logged again. */
export function resetAppCheckWarnings() {
  warnedMissing = false
}

export interface AppCheckEnv {
  APPCHECK_DEBUG_TOKEN?: string
  FIREBASE_APP_ID?: string
  FIREBASE_TOKEN_API_KEY?: string
  [key: string]: unknown
}

/** Called at the top of each request. The values never change in one deploy. */
export function configureAppCheck(env: AppCheckEnv, project: string) {
  const debugToken = env.APPCHECK_DEBUG_TOKEN?.trim()
  const appId = env.FIREBASE_APP_ID?.trim()
  const apiKey = env.FIREBASE_TOKEN_API_KEY?.trim()
  const next =
    debugToken && appId && apiKey
      ? { debugToken, appId, apiKey, project }
      : null
  if (next?.debugToken !== config?.debugToken) {
    cached = undefined
    pending = undefined
    failedUntil = 0
  }
  config = next
  // Once per Worker start, names only: a missing or misspelled secret would
  // otherwise leave no trace at all. Never log a value.
  if (!next && !warnedMissing) {
    warnedMissing = true
    const missing = (
      [
        ['APPCHECK_DEBUG_TOKEN', debugToken],
        ['FIREBASE_APP_ID', appId],
        ['FIREBASE_TOKEN_API_KEY', apiKey],
      ] as const
    )
      .filter(([, value]) => !value)
      .map(([name]) => name)
    console.warn(
      `App Check is off for the connector. Not set: ${missing.join(', ')}.`,
    )
  }
}

async function exchange(fetcher: Fetch, now: number) {
  if (!config) return undefined
  const { debugToken, appId, apiKey, project } = config
  try {
    const response = await fetcher(
      `https://firebaseappcheck.googleapis.com/v1/projects/${project}/apps/${appId}:exchangeDebugToken?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'manual',
        signal: AbortSignal.timeout(3000),
        body: JSON.stringify({ debugToken }),
      },
    )
    if (!response.ok) return fail(now, `HTTP ${response.status}`)
    const body = (await response.json()) as { token?: string; ttl?: string }
    if (!body.token) return fail(now, 'no token in the reply')
    const seconds = Number.parseInt(body.ttl ?? '', 10) || 3600
    // Renew five minutes early.
    cached = { token: body.token, expires: now + (seconds - 300) * 1000 }
    console.log(
      `App Check token obtained for the connector (valid ${seconds}s).`,
    )
    return body.token
  } catch {
    return fail(now, 'no answer')
  }
}

/**
 * Not enforcing yet: send the request without a token. Enforcing: Firestore
 * answers 403 and the caller sees the usual Firebase error. Either way say so
 * in the Worker log (status only, nothing from a user) and do not ask again
 * for a minute, because this API has a small quota and a Worker request may
 * make only a few outgoing calls.
 */
function fail(now: number, reason: string) {
  failedUntil = now + RETRY_AFTER_MS
  console.warn(`App Check exchange failed (${reason}).`)
  return undefined
}

/** The token to send as X-Firebase-AppCheck, or undefined when not configured. */
export function appCheckToken(
  fetcher: Fetch,
  now: number = Date.now(),
): Promise<string | undefined> {
  if (!config) return Promise.resolve(undefined)
  if (cached && cached.expires > now) return Promise.resolve(cached.token)
  if (now < failedUntil) return Promise.resolve(undefined)
  pending ??= exchange(fetcher, now).finally(() => {
    pending = undefined
  })
  return pending
}
