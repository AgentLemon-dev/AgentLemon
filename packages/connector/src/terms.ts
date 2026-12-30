/**
 * A connected AI app stops working for a person until they have accepted the
 * live Terms and Privacy Policy (README section 4, 2026-12-30). Their record is
 * the same private document the site writes; this only reads it, with their own
 * sign-in. Nothing is stored: a "yes" is kept in this isolate's memory for a few
 * minutes to save repeat reads, and a "no" is never kept, so accepting on the
 * site takes effect on the next request.
 */
import {
  LEGAL_VERSION,
  PRIVACY_VERSION,
  TERMS_VERSION,
} from '../../../src/lib/legalVersion'
import type { Firestore } from './firebase'

export const AGREEMENT_CACHE_MS = 10 * 60 * 1000
const MAX_CACHED = 5000

/** While either wording is a placeholder there is nothing to have accepted. */
export const REQUIRED_VERSION =
  TERMS_VERSION === 'draft' || PRIVACY_VERSION === 'draft'
    ? null
    : LEGAL_VERSION

export const termsMessage = (site: string) =>
  `AgentLemon's Terms of Service or Privacy Policy need your acceptance before this app can use your account. Tell the user to open ${site}, sign in, accept them, and then try again.`

export function createTermsCheck(
  now: () => number,
  required: string | null = REQUIRED_VERSION,
) {
  const agreedUntil = new Map<string, number>()
  return async function accepted(db: Firestore, uid: string) {
    if (required === null) return true
    if ((agreedUntil.get(uid) ?? 0) > now()) return true
    const record = await db.get(`users/${uid}/private/terms_agreement`)
    if (record?.fields.version !== required) return false
    if (agreedUntil.size >= MAX_CACHED) agreedUntil.clear()
    agreedUntil.set(uid, now() + AGREEMENT_CACHE_MS)
    return true
  }
}
