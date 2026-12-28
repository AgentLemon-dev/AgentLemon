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
): 'off' | 'on' {
  // Practice mode (docs/LOCAL_TESTING.md) talks to the local emulators, which
  // never check tokens, and must not call Google.
  if (emulator) return 'off'
  return siteKey?.trim() ? 'on' : 'off'
}

let started = false

/** Call once, right after initializeApp and before any Firestore call. */
export function startAppCheck(app: FirebaseApp) {
  if (started) return
  // Optional chaining: tests run this file under tsx, where import.meta.env is absent.
  const env = import.meta.env
  const siteKey = env?.VITE_APPCHECK_SITE_KEY?.trim()
  if (appCheckPlan(siteKey, env?.VITE_FIREBASE_EMULATOR === '1') === 'off')
    return
  started = true
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey!),
      isTokenAutoRefreshEnabled: true,
    })
  } catch {
    // A blocked reCAPTCHA script must never break the page. While Firestore
    // is not enforcing, requests simply go through without a token.
  }
}
