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
  }
  config = next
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
    if (!response.ok) return undefined
    const body = (await response.json()) as { token?: string; ttl?: string }
    if (!body.token) return undefined
    const seconds = Number.parseInt(body.ttl ?? '', 10) || 3600
    // Renew five minutes early.
    cached = { token: body.token, expires: now + (seconds - 300) * 1000 }
    return body.token
  } catch {
    // Not enforcing yet: send the request without a token. Enforcing: Firestore
    // answers 403 and the caller sees the usual Firebase error.
    return undefined
  }
}

/** The token to send as X-Firebase-AppCheck, or undefined when not configured. */
export function appCheckToken(
  fetcher: Fetch,
  now: number = Date.now(),
): Promise<string | undefined> {
  if (!config) return Promise.resolve(undefined)
  if (cached && cached.expires > now) return Promise.resolve(cached.token)
  pending ??= exchange(fetcher, now).finally(() => {
    pending = undefined
  })
  return pending
}
