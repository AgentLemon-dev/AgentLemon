import type { FirebaseApp } from 'firebase/app'
import {
  ReCaptchaEnterpriseProvider,
  initializeAppCheck,
} from 'firebase/app-check'

/**
 * Firebase App Check (docs/ABUSE_PROTECTION.md). Every Firestore request from
 * the site carries a short-lived token that only a real page on our own
 * domains can get. Firestore decides whether to turn away requests without one
 * (the "Enforce" switch in the Firebase console), so this file can ship long
 * before enforcement is switched on, and does nothing until the public
 * reCAPTCHA site key is set in `.env.production` as VITE_APPCHECK_SITE_KEY.
 */
export function appCheckPlan(
  siteKey: string | undefined,
  emulator: boolean,
  testInPracticeMode = false,
): 'off' | 'on' {
  // Practice mode (docs/LOCAL_TESTING.md) talks to the local emulators, which
  // never check tokens, and must not call Google. The one exception is the
  // browser test that proves a blocked Google script cannot stop sign-in.
  if (emulator && !testInPracticeMode) return 'off'
  return siteKey?.trim() ? 'on' : 'off'
}

/** How long a page waits for Google's bot check before it goes on without. */
export const TOKEN_WAIT_MS = 5000
/** After a failure, skip the wait for this long so requests are not slowed. */
export const RETRY_AFTER_MS = 60_000

interface Provider {
  initialize(app: FirebaseApp): void
  getToken(): Promise<unknown>
  isEqual?(other: unknown): boolean
}

/**
 * Firebase's own code waits forever when Google's script is blocked (an ad
 * blocker, a company network, a country that blocks google.com), and sign-in
 * and the database wait behind it. This gives up after a few seconds so the
 * request goes ahead without a token. While Firestore is not enforcing that is
 * harmless; once it is, those requests are refused, which is the honest result.
 */
export function boundedProvider(
  inner: Provider,
  options: { wait?: number; retryAfter?: number; now?: () => number } = {},
): Provider {
  const wait = options.wait ?? TOKEN_WAIT_MS
  const retryAfter = options.retryAfter ?? RETRY_AFTER_MS
  const now = options.now ?? Date.now
  let failedAt = -Infinity
  return {
    initialize: (app) => inner.initialize(app),
    isEqual: (other) => inner.isEqual?.(other) ?? false,
    async getToken() {
      if (now() - failedAt < retryAfter)
        throw new Error('App Check unavailable, skipped')
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        return await Promise.race([
          inner.getToken(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error('App Check timed out')),
              wait,
            )
          }),
        ])
      } catch (error) {
        failedAt = now()
        throw error
      } finally {
        clearTimeout(timer)
      }
    },
  }
}

let started = false

/** Call once, right after initializeApp and before any Firestore call. */
export function startAppCheck(app: FirebaseApp) {
  if (started) return
  // Optional chaining: tests run this file under tsx, where import.meta.env is absent.
  const env = import.meta.env
  const siteKey = env?.VITE_APPCHECK_SITE_KEY?.trim()
  if (
    appCheckPlan(
      siteKey,
      env?.VITE_FIREBASE_EMULATOR === '1',
      env?.VITE_APPCHECK_IN_PRACTICE_MODE === '1',
    ) === 'off'
  )
    return
  started = true
  try {
    const inner = new ReCaptchaEnterpriseProvider(
      siteKey!,
    ) as unknown as Provider
    initializeAppCheck(app, {
      provider: boundedProvider(inner) as never,
      isTokenAutoRefreshEnabled: true,
    })
  } catch {
    // A failure to start must never break the page.
  }
}
