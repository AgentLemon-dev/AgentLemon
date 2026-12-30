import { LEGAL_VERSION } from '@/lib/legal'
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app'
import {
  browserPopupRedirectResolver,
  connectAuthEmulator,
  getRedirectResult,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth'
import { AUTH_DEADLINE_MS } from '@/auth/authDeadline'
import {
  popupUnavailable,
  prefersRedirect,
  readBrowserTraits,
  REDIRECT_MAX_AGE_MS,
} from '@/auth/googleSignIn'
import { getFirebaseApp } from '@/lib/firebaseApp'
import { useEmulators } from '@/lib/firebaseAuthInstance'
import { CONNECTOR_ORIGIN } from './connectorConfig'

export interface ConsentDetails {
  host: string
  name: string
  loopback: boolean
  scopes: string[]
}

/**
 * A Google redirect leaves /connect and comes back to it without the `#r=`
 * ticket, which the page removes from the address on arrival. The ticket, the
 * save choice and the isolated app's name wait here, in this tab only, so the
 * page can finish the same consent. Firebase keys its pending redirect by app
 * name, so the name must survive the round trip too.
 */
export interface ConnectRedirect {
  app: string
  r: string
  save: boolean
  at: number
}

const REDIRECT_KEY = 'agentlemon.connect.redirect'

export function peekConnectRedirect(now = Date.now()): ConnectRedirect | null {
  try {
    const raw = sessionStorage.getItem(REDIRECT_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<ConnectRedirect>
    if (
      typeof value.app !== 'string' ||
      !value.app.startsWith('connector-') ||
      typeof value.r !== 'string' ||
      !value.r ||
      typeof value.save !== 'boolean' ||
      typeof value.at !== 'number' ||
      now - value.at < 0 ||
      now - value.at >= REDIRECT_MAX_AGE_MS
    ) {
      sessionStorage.removeItem(REDIRECT_KEY)
      return null
    }
    return value as ConnectRedirect
  } catch {
    return null
  }
}

export function clearConnectRedirect() {
  try {
    sessionStorage.removeItem(REDIRECT_KEY)
  } catch {
    // Nothing stored.
  }
}

function storeConnectRedirect(value: ConnectRedirect) {
  sessionStorage.setItem(REDIRECT_KEY, JSON.stringify(value))
}

export interface ConnectGoogleOptions {
  redirect?: boolean
  /** The consent ticket and save choice to restore after a redirect. */
  r: string
  save: boolean
}

export function freshConnectorSession(resume?: ConnectRedirect | null) {
  let app: FirebaseApp | undefined
  let auth: ReturnType<typeof initializeAuth> | undefined
  const appName = resume?.app ?? `connector-${crypto.randomUUID()}`
  let emulatorDb = false
  function instance() {
    if (auth) return auth
    app = initializeApp(getFirebaseApp().options, appName)
    auth = initializeAuth(app, {
      persistence: inMemoryPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    })
    if (useEmulators)
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', {
        disableWarnings: true,
      })
    return auth
  }
  return {
    async prepare() {
      await instance().authStateReady()
    },
    async signInWithEmail(email: string, password: string): Promise<User> {
      return (await signInWithEmailAndPassword(instance(), email, password))
        .user
    },
    async signInWithGoogle(options: ConnectGoogleOptions): Promise<User> {
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      const redirect = (): Promise<never> => {
        storeConnectRedirect({
          app: appName,
          r: options.r,
          save: options.save,
          at: Date.now(),
        })
        return signInWithRedirect(instance(), provider)
      }
      if (options.redirect || prefersRedirect(readBrowserTraits()))
        return redirect()
      try {
        return (await signInWithPopup(instance(), provider)).user
      } catch (error) {
        if (popupUnavailable(error)) return redirect()
        throw error
      }
    },
    /** After a redirect back to /connect: the Google user, or null. */
    async completeRedirect(): Promise<User | null> {
      return (await getRedirectResult(instance()))?.user ?? null
    },
    refreshToken: () => auth?.currentUser?.refreshToken ?? null,
    /**
     * The sign-in here needed the Terms box ticked, so store that with this
     * session's own sign-in. Without it the app just connected would be refused
     * until the person also opened the site.
     */
    async recordAgreement(): Promise<void> {
      const user = auth?.currentUser
      if (!app || !user) return
      const {
        connectFirestoreEmulator,
        doc,
        getFirestore,
        serverTimestamp,
        setDoc,
      } = await import('firebase/firestore')
      const db = getFirestore(app)
      if (useEmulators && !emulatorDb) {
        connectFirestoreEmulator(db, '127.0.0.1', 8080)
        emulatorDb = true
      }
      await setDoc(doc(db, 'users', user.uid, 'private', 'terms_agreement'), {
        terms_schema_version: 1,
        version: LEGAL_VERSION,
        agreed_at: serverTimestamp(),
      })
    },
    async close() {
      const current = auth
      const currentApp = app
      auth = app = undefined
      if (current) await signOut(current).catch(() => {})
      if (currentApp) await deleteApp(currentApp).catch(() => {})
    },
  }
}

export async function connectorConsent<T>(
  step: 'describe' | 'complete' | 'deny',
  request: object,
): Promise<T> {
  const signal = AbortSignal.timeout(AUTH_DEADLINE_MS)
  try {
    const response = await fetch(`${CONNECTOR_ORIGIN}/connect/${step}`, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    })
    const result = await response.json()
    if (response.ok && step === 'describe' && !isConsentDetails(result))
      throw new Error('Could not load the connection request.')
    if (!response.ok)
      throw new Error(
        typeof result?.error === 'string'
          ? result.error
          : 'Could not connect to AgentLemon.',
      )
    return result as T
  } catch (error) {
    if (signal.aborted || error instanceof SyntaxError)
      throw new Error('Could not connect to AgentLemon.', { cause: error })
    throw error
  }
}

function isConsentDetails(value: unknown): value is ConsentDetails {
  if (!value || typeof value !== 'object') return false
  const details = value as Partial<ConsentDetails>
  return (
    typeof details.host === 'string' &&
    typeof details.name === 'string' &&
    typeof details.loopback === 'boolean' &&
    Array.isArray(details.scopes) &&
    details.scopes.every((scope) => typeof scope === 'string')
  )
}

export function finishConnectorConsent(finish: string) {
  if (
    typeof finish !== 'string' ||
    !finish.startsWith(`${CONNECTOR_ORIGIN}/authorize/finish?`)
  )
    throw new Error('Invalid connection response. Start again in your AI app.')
  window.location.replace(finish)
}
