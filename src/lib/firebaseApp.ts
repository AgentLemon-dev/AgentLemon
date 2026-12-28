import { getApp, getApps, initializeApp } from 'firebase/app'
import { startAppCheck } from './appCheck'

/** Sign-in domains the site is served from, besides the configured one. */
const OWN_AUTH_HOSTS = ['agentlemon.dev']

/**
 * Google sign-in by redirect (phones, Home Screen apps) only finishes when the
 * sign-in page is on the same site as the app, so a visitor on agentlemon.dev
 * signs in through agentlemon.dev, and everyone else through the configured
 * domain (agentlemon.web.app) exactly as before. agentlemon.dev needs its
 * `/__/auth/handler` address registered in Google Cloud (README section 4,
 * 2026-12-22).
 */
export function authDomainFor(
  host: string | undefined,
  configured: string | undefined,
): string | undefined {
  return host && OWN_AUTH_HOSTS.includes(host) ? host : configured
}

export function getFirebaseApp() {
  const env = import.meta.env
  if (
    !env.VITE_FIREBASE_API_KEY ||
    !env.VITE_FIREBASE_PROJECT_ID ||
    !env.VITE_FIREBASE_APP_ID
  )
    throw new Error(
      'Firebase requires VITE_FIREBASE_API_KEY, VITE_FIREBASE_PROJECT_ID, and VITE_FIREBASE_APP_ID',
    )
  if (getApps().length) return getApp()
  const app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    appId: env.VITE_FIREBASE_APP_ID,
    authDomain: authDomainFor(
      globalThis.location?.hostname,
      env.VITE_FIREBASE_AUTH_DOMAIN,
    ),
  })
  startAppCheck(app)
  return app
}
