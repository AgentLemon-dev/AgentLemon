import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onIdTokenChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from 'firebase/auth'
import type { User } from 'firebase/auth'
import { getAuthInstance } from './firebaseAuthInstance'
import type { AuthRuntime, AuthUser } from './auth'
import { sendVerificationFor } from './auth'
import {
  popupUnavailable,
  prefersRedirect,
  readBrowserTraits,
} from '@/auth/googleSignIn'
import { markGoogleRedirect } from '@/auth/redirectFlag'
import { setSessionHint } from '@/auth/session'

function userView(user: User): AuthUser {
  return {
    uid: user.uid,
    displayName: user.displayName ?? '',
    email: user.email ?? '',
    avatarUrl: user.photoURL,
    emailVerified: user.emailVerified,
    signedInAt: user.metadata.lastSignInTime,
  }
}
const auth = () => getAuthInstance()

export function prepareFirebaseAuth() {
  return auth().authStateReady()
}
export const firebaseAuth: AuthRuntime = {
  async signInWithGoogle(options) {
    const provider = new GoogleAuthProvider()
    const redirect = (): Promise<never> => {
      markGoogleRedirect()
      // The page reloads on return; the hint makes it restore the session.
      setSessionHint(true)
      return signInWithRedirect(auth(), provider)
    }
    if (options?.redirect || prefersRedirect(readBrowserTraits()))
      return redirect()
    try {
      return userView((await signInWithPopup(auth(), provider)).user)
    } catch (error) {
      if (popupUnavailable(error)) return redirect()
      throw error
    }
  },
  async completeGoogleRedirect() {
    const result = await getRedirectResult(auth())
    return result ? userView(result.user) : null
  },
  async signInWithEmail(email, password) {
    return userView(
      (await signInWithEmailAndPassword(auth(), email, password)).user,
    )
  },
  async signUpWithEmail(email, password, displayName) {
    const { user } = await createUserWithEmailAndPassword(
      auth(),
      email,
      password,
    )
    await updateProfile(user, { displayName })
    await sendEmailVerification(user)
    return userView(user)
  },
  async sendPasswordReset(email) {
    await sendPasswordResetEmail(auth(), email)
  },
  async sendVerificationEmail() {
    const instance = auth()
    await instance.authStateReady()
    await sendVerificationFor(instance.currentUser, sendEmailVerification)
  },
  async signOut() {
    await signOut(auth())
  },
  onAuthChange(listener) {
    return onIdTokenChanged(auth(), (user) =>
      listener(user ? userView(user) : null),
    )
  },
  async refreshUser() {
    const instance = auth()
    await instance.authStateReady()
    if (!instance.currentUser) return null
    await reload(instance.currentUser)
    await instance.currentUser.getIdToken(true)
    return userView(instance.currentUser)
  },
}
