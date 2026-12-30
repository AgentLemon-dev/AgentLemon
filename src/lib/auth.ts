/** Google and email/password sign-in. Firebase stays outside the browsing bundle. */
export interface AuthUser {
  uid: string
  displayName: string
  email: string
  avatarUrl: string | null
  emailVerified: boolean
  /** When this sign-in happened. A restored session keeps the same value. */
  signedInAt?: string
}

export interface GoogleSignInOptions {
  /** Skip the popup and sign in through a full-page redirect to Google. */
  redirect?: boolean
}

export interface AuthService {
  /**
   * Resolves with the user after a popup. A redirect navigates away and the
   * promise never settles; the sign-in finishes on return through
   * `completeGoogleRedirect`.
   */
  signInWithGoogle(options?: GoogleSignInOptions): Promise<AuthUser>
  /** After returning from a Google redirect: the signed-in user, or null. */
  completeGoogleRedirect(): Promise<AuthUser | null>
  signInWithEmail(email: string, password: string): Promise<AuthUser>
  signUpWithEmail(
    email: string,
    password: string,
    displayName: string,
  ): Promise<AuthUser>
  sendPasswordReset(email: string): Promise<void>
  sendVerificationEmail(): Promise<void>
  signOut(): Promise<void>
  onAuthChange(listener: (user: AuthUser | null) => void): () => void
}

export interface AuthRuntime extends Omit<
  AuthService,
  'completeGoogleRedirect'
> {
  completeGoogleRedirect?(): Promise<AuthUser | null>
  refreshUser(): Promise<AuthUser | null>
  /**
   * Is the address confirmed, as the security rules will see it? Asks the
   * server only when this page thinks it is not, and renews a stale token.
   */
  emailConfirmed(): Promise<boolean>
}

/** Shared by the SDK and local stub; keep the no-op and signed-out cases identical. */
export async function sendVerificationFor<T extends { emailVerified: boolean }>(
  user: T | null,
  send: (user: T) => Promise<void>,
): Promise<void> {
  if (!user) throw new Error('Sign in to send a verification email')
  if (!user.emailVerified) await send(user)
}

const sessionKey = 'agentlemon.auth-session'
function rememberedSession() {
  try {
    return globalThis.localStorage?.getItem(sessionKey) === '1'
  } catch {
    return false
  }
}
function rememberSession(user: AuthUser | null) {
  try {
    if (user) globalThis.localStorage?.setItem(sessionKey, '1')
    else globalThis.localStorage?.removeItem(sessionKey)
  } catch {
    /* Storage can be disabled. The current session still works. */
  }
}

function sameUser(a: AuthUser | null, b: AuthUser | null) {
  return (
    !!a &&
    !!b &&
    a.uid === b.uid &&
    a.displayName === b.displayName &&
    a.email === b.email &&
    a.avatarUrl === b.avatarUrl &&
    a.emailVerified === b.emailVerified &&
    a.signedInAt === b.signedInAt
  )
}

/** Dependency injection keeps service lifecycle tests independent of the SDK. */
export function createAuthService(
  load: () => Promise<AuthRuntime>,
  restore = rememberedSession(),
) {
  const listeners = new Set<(user: AuthUser | null) => void>()
  let current: AuthUser | null = null
  let pending: Promise<AuthRuntime> | undefined
  const emit = (next: AuthUser | null) => {
    // Same details, same object: a token renewal must not re-run page loads.
    const user = sameUser(current, next) ? current : next
    current = user
    rememberSession(user)
    for (const listener of listeners) listener(user)
  }
  const runtime = () =>
    (pending ??= load()
      .then((service) => {
        service.onAuthChange(emit)
        return service
      })
      .catch((error) => {
        pending = undefined
        throw error
      }))
  const service: AuthService = {
    async signInWithGoogle(options) {
      const user = await (await runtime()).signInWithGoogle(options)
      emit(user)
      return user
    },
    async completeGoogleRedirect() {
      const loaded = await runtime()
      const user = (await loaded.completeGoogleRedirect?.()) ?? null
      if (user) emit(user)
      return user
    },
    async signInWithEmail(email, password) {
      const user = await (await runtime()).signInWithEmail(email, password)
      emit(user)
      return user
    },
    async signUpWithEmail(email, password, displayName) {
      const user = await (
        await runtime()
      ).signUpWithEmail(email, password, displayName)
      emit(user)
      return user
    },
    async sendPasswordReset(email) {
      await (await runtime()).sendPasswordReset(email)
    },
    async sendVerificationEmail() {
      if (!pending && !restore)
        throw new Error('Sign in to send a verification email')
      await (await runtime()).sendVerificationEmail()
    },
    async signOut() {
      if (pending || restore) await (await runtime()).signOut()
      emit(null)
    },
    onAuthChange(listener) {
      listeners.add(listener)
      listener(current)
      if (restore)
        void runtime().catch((error) =>
          console.error('Unable to restore sign-in', error),
        )
      return () => {
        listeners.delete(listener)
      }
    },
  }
  return {
    service,
    async refreshUser() {
      const user = await (await runtime()).refreshUser()
      emit(user)
      return user
    },
    async emailConfirmed() {
      return (await runtime()).emailConfirmed()
    },
  }
}

const ready = createAuthService(
  async () => (await import('./firebaseAuth')).firebaseAuth,
)
export const authService: AuthService = ready.service
/** Call after following an email verification link to reload the user and token. */
export const refreshAuthUser = ready.refreshUser
export const isEmailConfirmed = ready.emailConfirmed
