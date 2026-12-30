/**
 * The live wording of the Terms and the Privacy Policy. On its own because the
 * connector imports it too, and the connector has no browser types.
 */

/**
 * Which wording is live, one per document. Change the one whose text changes (a
 * date such as '2027-01-15' works); everyone is then asked to agree again, the
 * next time they open the site signed in. While the wording is a placeholder
 * both read `draft`.
 */
export const TERMS_VERSION: string = 'draft'
export const PRIVACY_VERSION: string = 'draft'

/** What a person's agreement records: both versions, so either one can change. */
export function legalVersion(terms: string, privacy: string): string {
  return `${terms}+${privacy}`
}
export const LEGAL_VERSION = legalVersion(TERMS_VERSION, PRIVACY_VERSION)
