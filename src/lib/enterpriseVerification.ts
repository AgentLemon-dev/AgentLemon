/**
 * The DNS record that proves a company controls its web address. Shared by the
 * Enterprise page, which shows it, and the job that looks for it.
 */
export const DNS_LABEL = '_agentlemon-enterprise'
const DNS_KEY = 'agentlemon-enterprise='
/** The label shown before 2026-12-29. Records already added keep working. */
const OLD_LABEL = '_agentforce-enterprise'
const OLD_KEY = 'agentforce-enterprise='

export const dnsHost = (domain: string) => `${DNS_LABEL}.${domain}`
export const dnsValue = (challenge: string) => DNS_KEY + challenge

/** Every record that counts as proof, the current one first. */
export function acceptedRecords(domain: string, challenge: string) {
  return [
    { host: dnsHost(domain), value: dnsValue(challenge) },
    { host: `${OLD_LABEL}.${domain}`, value: OLD_KEY + challenge },
  ]
}

// Same list as demoCompanyEmail in firestore.rules.
const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'mail.com',
  'msn.com',
  'yandex.com',
  'gmx.com',
])

export const isPersonalEmailDomain = (domain: string) =>
  PERSONAL_EMAIL_DOMAINS.has(domain.toLowerCase())
