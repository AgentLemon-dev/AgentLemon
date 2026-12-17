/**
 * Test accounts (README section 4, 2026-12-16). An admin lists an email under
 * `test_accounts/<email>`; that account wipes itself in its own browser when it
 * signs in, so it always starts as a brand new account. Pure helpers only.
 * Nothing here imports Firebase.
 */
export type TestAccountMode = 'always' | 'once'

export const TEST_ACCOUNT_MODES: readonly TestAccountMode[] = ['always', 'once']

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/

/** The document id: the email in lower case. Null when it is not an email. */
export function testAccountId(email: string): string | null {
  const id = email.trim().toLowerCase()
  return id.length <= 320 && EMAIL.test(id) && !id.includes('/') ? id : null
}

const SEEN_PREFIX = 'agentlemon.testaccount.seen.'

/**
 * True once per sign-in. A restored session keeps the same sign-in time, so a
 * normal page load answers false and costs no Firestore read. The time is
 * remembered before anything is deleted, so a reload cannot wipe twice.
 */
export function isNewSignIn(uid: string, signedInAt: string | undefined) {
  if (!signedInAt) return false
  try {
    const storage = globalThis.localStorage
    if (storage.getItem(SEEN_PREFIX + uid) === signedInAt) return false
    storage.setItem(SEEN_PREFIX + uid, signedInAt)
    return true
  } catch {
    return false
  }
}

/**
 * Undo isNewSignIn for this user, so the next page load asks again. Used when
 * the reset check could not run (the read failed), so a hiccup right after
 * sign-in does not skip the reset until the next sign-in.
 */
export function forgetSignIn(uid: string): void {
  try {
    globalThis.localStorage.removeItem(SEEN_PREFIX + uid)
  } catch {
    /* Storage can be disabled. */
  }
}

/** Forget what this browser remembers about the user, so setup runs again. */
export function clearBrowserMemory(uid: string): void {
  try {
    const storage = globalThis.localStorage
    const doomed: string[] = []
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i)
      if (!key) continue
      // Keys named for this user (profile memory, review notices, bell) and
      // the Academy progress, which is per browser.
      if (
        (key.startsWith('agentlemon') && key.includes(uid)) ||
        key === 'agentlemon.academy.done' ||
        // Per-browser "seen" flags of the first-visit pop-up and the
        // connector steps (README section 4, 2026-12-17), so a reset account
        // sees both again.
        key === 'agentlemon.firstVisit.seen' ||
        key === 'agentlemon.connectorSteps.seen'
      )
        if (!key.startsWith(SEEN_PREFIX)) doomed.push(key)
    }
    doomed.forEach((key) => storage.removeItem(key))
  } catch {
    /* Storage can be disabled; the next visit simply asks again. */
  }
}
