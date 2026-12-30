// Opens company workspaces whose DNS code is in place (docs/ENTERPRISE.md).
// Scheduled in .github/workflows/enterprise-verification.yml. A registration is
// the document `enterprise_registrations/<uid>`.
//
// The repository and its logs are public: log counts and fixed words only,
// never a company, domain, email, account id or error message.
import { Resolver } from 'node:dns/promises'
import { pathToFileURL } from 'node:url'
import type { Auth } from 'firebase-admin/auth'
import { FieldPath, type Firestore } from 'firebase-admin/firestore'
import {
  acceptedRecords,
  isPersonalEmailDomain,
} from '../src/lib/enterpriseVerification'

export type Outcome =
  | 'opened' // the workspace exists and this person is its administrator
  | 'joined' // a colleague was first, so this became an access request
  | 'waiting' // the DNS code is not there yet
  | 'ineligible' // the account or registration cannot be verified
  | 'changed' // edited while it was being checked; the next run looks again

export type ResolveTxt = (host: string) => Promise<string[][]>

const NOT_THERE = new Set(['ENOTFOUND', 'ENODATA'])
const PAGE = 100
const AT_ONCE = 10

async function hasRecord(
  resolveTxt: ResolveTxt,
  domain: string,
  challenge: string,
): Promise<boolean> {
  let problem: unknown
  for (const { host, value } of acceptedRecords(domain, challenge)) {
    try {
      const records = await resolveTxt(host)
      if (records.some((parts) => parts.join('') === value)) return true
    } catch (error) {
      if (!NOT_THERE.has((error as { code?: string }).code ?? ''))
        problem = error
    }
  }
  // A company's broken DNS server is theirs to fix, so it only means waiting.
  if (problem && !(problem as { code?: string }).code) throw problem
  return false
}

export async function verifyRegistration(
  db: Firestore,
  auth: Auth,
  uid: string,
  resolveTxt: ResolveTxt,
): Promise<Outcome> {
  const registration = db.doc(`enterprise_registrations/${uid}`)
  const pending = (await registration.get()).data()
  if (!pending) return 'changed'
  const { domain, name, challenge } = pending
  if (
    typeof domain !== 'string' ||
    !/^[a-z0-9][a-z0-9.-]{1,251}[a-z0-9]$/.test(domain) ||
    isPersonalEmailDomain(domain) ||
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 100 ||
    typeof challenge !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(challenge)
  )
    return 'ineligible'

  const user = await auth.getUser(uid).catch((error: { code?: string }) => {
    if (error.code === 'auth/user-not-found') return null
    throw error
  })
  const email = user?.email
  if (
    !user ||
    !email ||
    user.disabled ||
    !user.emailVerified ||
    email.split('@').length !== 2 ||
    email.split('@')[1].toLowerCase() !== domain ||
    (await db.doc(`frozen_accounts/${uid}`).get()).exists
  )
    return 'ineligible'

  const org = db.doc(`enterprise_orgs/${domain}`)
  const proven =
    (await org.get()).exists || (await hasRecord(resolveTxt, domain, challenge))
  if (!proven) return 'waiting'

  const member = org.collection('members').doc(uid)
  const request = org.collection('requests').doc(uid)
  return db.runTransaction(async (tx): Promise<Outcome> => {
    const [existing, latest, membership] = await Promise.all([
      tx.get(org),
      tx.get(registration),
      tx.get(member),
    ])
    if (
      latest.get('challenge') !== challenge ||
      latest.get('domain') !== domain ||
      latest.get('name') !== name
    )
      return 'changed'
    if (existing.exists) {
      // The workspace belongs to whoever proved it first. Everyone after
      // that needs the administrator's approval, DNS code or not.
      if (!membership.exists) tx.set(request, { email })
      tx.delete(registration)
      return 'joined'
    }
    tx.create(org, { name, domain, verifiedAt: new Date() })
    tx.create(member, { role: 'admin', active: true, email })
    tx.delete(registration)
    return 'opened'
  })
}

export async function processRegistrations(
  db: Firestore,
  auth: Auth,
  resolveTxt: ResolveTxt,
): Promise<Record<Outcome | 'failed', number>> {
  const total = {
    opened: 0,
    joined: 0,
    waiting: 0,
    ineligible: 0,
    changed: 0,
    failed: 0,
  }
  let after: string | undefined
  for (;;) {
    let query = db
      .collection('enterprise_registrations')
      .orderBy(FieldPath.documentId())
      .limit(PAGE)
    if (after) query = query.startAfter(after)
    const page = (await query.get()).docs.map((doc) => doc.id)
    for (let i = 0; i < page.length; i += AT_ONCE)
      await Promise.all(
        page.slice(i, i + AT_ONCE).map(async (uid) => {
          try {
            total[await verifyRegistration(db, auth, uid, resolveTxt)] += 1
          } catch {
            total.failed += 1
          }
        }),
      )
    if (page.length < PAGE) return total
    after = page.at(-1)
  }
}

export function dnsLookup(): ResolveTxt {
  const resolver = new Resolver({ timeout: 5000, tries: 2 })
  return (host) => resolver.resolveTxt(host)
}

async function main() {
  const { applicationDefault, initializeApp } =
    await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const { getAuth } = await import('firebase-admin/auth')
  const app = initializeApp({
    credential: applicationDefault(),
    projectId: process.env.GOOGLE_CLOUD_PROJECT ?? 'agentforge-b10db',
  })
  const total = await processRegistrations(
    getFirestore(app),
    getAuth(app),
    dnsLookup(),
  )
  console.log(JSON.stringify(total))
  if (total.failed > 0) process.exitCode = 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main()
