import { PRIVACY_VERSION, TERMS_VERSION } from '@/lib/legal'

export type LegalKind = 'terms' | 'privacy'

export const LEGAL_TITLES: Record<LegalKind, string> = {
  terms: 'Terms of Service',
  privacy: 'Privacy Policy',
}

/**
 * The text of a legal page. It has no router or browser calls, so the same
 * markup is shown by the app and written into the page's HTML at build time
 * (scripts/build-seo.tsx). PLACEHOLDER ONLY: the final wording is not final and
 * this repository can be read by anyone, so it is added in a later change,
 * once the owners have approved it.
 */
export function LegalDocument({ kind }: { kind: LegalKind }) {
  return (
    <>
      <p>
        This is a placeholder page. The {LEGAL_TITLES[kind]} for AgentLemon will
        be published here.
      </p>
      <p>
        Version in effect:{' '}
        <span data-testid="legal-version">
          {kind === 'terms' ? TERMS_VERSION : PRIVACY_VERSION}
        </span>
        .
      </p>
      <p>
        Questions in the meantime? Use the Report content link at the bottom of
        any page, or the Report a bug link, and say what you need.
      </p>
    </>
  )
}
