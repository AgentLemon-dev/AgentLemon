/**
 * The live wording of the Terms and the Privacy Policy. On its own because the
 * connector imports it too, and the connector has no browser types.
 */

/**
 * LAUNCH DAY is this one line: the day the pages go live, as '2027-01-15'. It
 * sets the initial effective date and version for both pages. While it is null the
 * versions read `draft`, the main build refuses to deploy and connected apps
 * are not checked.
 */
export const LAUNCH_DATE: string | null = '2026-12-30'

/**
 * Which wording is live, one per document. After launch, change the one whose
 * text changes (a new date works); everyone is then asked to agree again, the
 * next time they open the site signed in.
 */
export const TERMS_VERSION: string = LAUNCH_DATE ?? 'draft'
export const PRIVACY_VERSION: string = LAUNCH_DATE ? '2027-01-02' : 'draft'

/** What a person's agreement records: both versions, so either one can change. */
export function legalVersion(terms: string, privacy: string): string {
  return `${terms}+${privacy}`
}
export const LEGAL_VERSION = legalVersion(TERMS_VERSION, PRIVACY_VERSION)
