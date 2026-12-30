/** Rules for the Delete account button (docs/ACCOUNT_DELETION.md). */

/** The word a person types to confirm. */
export const CONFIRM_WORD = 'DELETE'

/**
 * The rules accept a request only within this long of signing in
 * (`firestore.rules`, `account_deletions`). Keep the two in step.
 */
export const RECENT_SIGN_IN_MS = 10 * 60 * 1000

/** Shown on the page the person lands on after the request. */
export const REQUESTED_FLAG = 'agentlemon.account-deletion-requested'

export function signedInRecently(
  signedInAt: string | undefined,
  now: number = Date.now(),
): boolean {
  if (!signedInAt) return false
  const at = Date.parse(signedInAt)
  if (Number.isNaN(at)) return false
  // A small allowance for clocks that disagree by a few seconds.
  return now - at < RECENT_SIGN_IN_MS - 30_000
}

export function confirmed(typed: string): boolean {
  return typed.trim() === CONFIRM_WORD
}
