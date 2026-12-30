/**
 * Terms agreement and content reports (README section 4, 2026-12-27 draft).
 * Pure: no React and no Firebase, so tests and the build import it directly.
 */
import {
  LAUNCH_DATE,
  LEGAL_VERSION,
  PRIVACY_VERSION,
  TERMS_VERSION,
  legalVersion,
} from './legalVersion'

export {
  LAUNCH_DATE,
  TERMS_VERSION,
  PRIVACY_VERSION,
  LEGAL_VERSION,
  legalVersion,
}

/**
 * This browser's note that this person's stored agreement is current, so the
 * record is read once per wording and not on every page load. The name starts
 * `agentlemon` and holds the uid, so clearBrowserMemory removes it.
 */
export function agreedKey(uid: string): string {
  return `agentlemon.terms-ok.${uid}`
}

/** The sentence beside the sign-in and sign-up tick box. */
export const AGREEMENT_TEXT_BEFORE = "I'm 13 or older, I agree to the "
export const AGREEMENT_TEXT_MIDDLE = ", and I've read the "

/** The private document at users/{uid}/private/terms_agreement. */
export interface TermsAgreementDoc {
  terms_schema_version: 1
  version: string
  /** A server timestamp when stored; the rules require it to be the write time. */
  agreed_at: unknown
}

/** A stored agreement, or null if it is not one we wrote. */
export function readTermsAgreement(
  data: unknown,
): { version: string; agreedAt: Date } | null {
  if (!data || typeof data !== 'object') return null
  const record = data as Record<string, unknown>
  if (record.terms_schema_version !== 1) return null
  if (typeof record.version !== 'string' || !record.version) return null
  const at = record.agreed_at
  const date =
    at &&
    typeof at === 'object' &&
    'toDate' in at &&
    typeof at.toDate === 'function'
      ? (at.toDate() as Date)
      : null
  if (!date || Number.isNaN(date.getTime())) return null
  return { version: record.version, agreedAt: date }
}

/** True when this person has agreed to the wording that is live now. */
export function hasAgreedToCurrent(
  stored: { version: string } | null,
  current = LEGAL_VERSION,
): boolean {
  return stored !== null && stored.version === current
}

const TICK_KEY = 'agentlemon.terms-ticked'

/**
 * The tick box is on the sign-in dialog, but the person may finish signing in
 * after the page reloads (Google redirect). So the tick is remembered for this
 * tab only, and the signed-in app writes the record once it knows who signed in.
 */
export function rememberTick(storage: Pick<Storage, 'setItem'>): void {
  try {
    storage.setItem(TICK_KEY, LEGAL_VERSION)
  } catch {
    /* Storage blocked: the person is asked again at the next sign-in. */
  }
}

/** The version ticked in this tab, cleared by reading it. Null if none. */
export function takeTick(
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
): string | null {
  try {
    const value = storage.getItem(TICK_KEY)
    if (value !== null) storage.removeItem(TICK_KEY)
    return value
  } catch {
    return null
  }
}

/** Why someone is reporting. `other` needs details; the rest may add them. */
export const REPORT_REASONS = [
  { value: 'intimate-image', label: 'Intimate image without consent' },
  { value: 'illegal', label: 'Illegal content' },
  { value: 'harmful', label: 'Harmful or dangerous' },
  { value: 'harassment', label: 'Harassment or hate' },
  { value: 'copyright', label: 'Copyright or ownership' },
  { value: 'private-info', label: 'Private information or secrets' },
  { value: 'spam', label: 'Spam or scam' },
  { value: 'other', label: 'Something else' },
] as const
export type ReportReason = (typeof REPORT_REASONS)[number]['value']

/**
 * A report of an intimate image is a removal request (US TAKE IT DOWN Act): it
 * carries a typed signature, this statement and a way to reach the sender.
 */
export const GOOD_FAITH_TEXT =
  'I believe in good faith that this image was shared without the consent of the person shown, and that what I have written here is true. I am that person, or I am allowed to act for them.'
export const REMOVAL_HOURS = 48
export const REMOVAL_PROMISE = `US law requires an image reported in a valid request to be removed within ${REMOVAL_HOURS} hours.`

/** These have their own hourly pool, so other reports cannot use it up. */
export function reportRateKey(
  uid: string | undefined,
  reason: ReportReason,
): string {
  const base = uid ?? 'anonymous'
  return reason === 'intimate-image' ? `${base}_intimate` : base
}

export function reportRateLimit(reason: ReportReason): number {
  return reason === 'intimate-image' ? 20 : 10
}

/** How long is left of the 48 hours, for the admin inbox. */
export function removalTimeLeft(createdAt: string, now: number): string | null {
  const sent = Date.parse(createdAt)
  if (Number.isNaN(sent)) return null
  const left = sent + REMOVAL_HOURS * 3_600_000 - now
  const minutes = Math.floor(Math.abs(left) / 60_000)
  const span = `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  return left < 0 ? `Overdue by ${span}` : `${span} left`
}

export type ContentReportStatus = 'new' | 'reviewing' | 'actioned' | 'dismissed'

/** Letters and digits with no 0, 1, I, L, O or U, so a number is easy to read out. */
const NUMBER_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ'
export const REPORT_NUMBER_LENGTH = 8
const NUMBER_PATTERN = /^[2-9A-HJKMNP-TV-Z]{8}$/

/**
 * A new report number: 8 characters from a 30 letter alphabet (about 6.5 x 10^11
 * values). It is the report's document id, so a repeat is refused by the
 * database and the sender simply tries another.
 */
export function newReportNumber(random: (n: number) => Uint8Array): string {
  let out = ''
  // Reject bytes past the largest multiple of 30 so every character is equally likely.
  const limit = 256 - (256 % NUMBER_ALPHABET.length)
  while (out.length < REPORT_NUMBER_LENGTH) {
    for (const byte of random(16)) {
      if (byte < limit && out.length < REPORT_NUMBER_LENGTH)
        out += NUMBER_ALPHABET[byte % NUMBER_ALPHABET.length]
    }
  }
  return out
}

export function isReportNumber(value: string): boolean {
  return NUMBER_PATTERN.test(value)
}

/** How a number is shown to people: R-7KQ2M9XD. */
export function showReportNumber(id: string): string {
  return `R-${id}`
}

/** Reads "R-7KQ2M9XD", "r 7kq2m9xd" or a bare code; null if it is not a number. */
export function parseReportNumber(text: string): string | null {
  const upper = text.trim().toUpperCase()
  if (isReportNumber(upper)) return upper
  const bare = upper.replace(/^R[-\s]/, '')
  return isReportNumber(bare) ? bare : null
}

/**
 * Stops a production build while either wording is still a placeholder, so
 * unfinished Terms and Privacy pages cannot go live and nobody is recorded as
 * agreeing to a version called "draft". A build for the main branch (a deploy
 * or the hourly export) fails; a pull request build does not.
 */
export function legalNotReadyForDeploy(
  env: Record<string, string | undefined>,
  terms = TERMS_VERSION,
  privacy = PRIVACY_VERSION,
): string | null {
  if (terms !== 'draft' && privacy !== 'draft') return null
  const onMain = env.GITHUB_REF === 'refs/heads/main'
  const isPullRequest = env.GITHUB_EVENT_NAME === 'pull_request'
  if (!onMain || isPullRequest) return null
  return 'TERMS_VERSION or PRIVACY_VERSION in src/lib/legalVersion.ts is still "draft". Set LAUNCH_DATE there, then build again.'
}

const DELETE_ONLY_KEY = 'agentlemon.delete-only'

/**
 * Someone who will not accept the Terms can still sign in to delete their
 * account. This tab remembers that choice (through a Google redirect and a
 * reload), and the app then offers nothing but deleting and signing out.
 */
export function setDeleteOnly(
  storage: Pick<Storage, 'setItem' | 'removeItem'>,
  on: boolean,
): void {
  try {
    if (on) storage.setItem(DELETE_ONLY_KEY, '1')
    else storage.removeItem(DELETE_ONLY_KEY)
  } catch {
    /* Storage blocked: the normal question is asked instead. */
  }
}

export function isDeleteOnly(storage: Pick<Storage, 'getItem'>): boolean {
  try {
    return storage.getItem(DELETE_ONLY_KEY) === '1'
  } catch {
    return false
  }
}
