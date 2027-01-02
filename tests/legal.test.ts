import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import * as React from 'react'
import {
  hasAgreedToCurrent,
  isDeleteOnly,
  isReportNumber,
  setDeleteOnly,
  legalVersion,
  PRIVACY_VERSION,
  TERMS_VERSION,
  legalNotReadyForDeploy,
  LEGAL_VERSION,
  REPORT_REASONS,
  removalTimeLeft,
  reportRateKey,
  newReportNumber,
  parseReportNumber,
  readTermsAgreement,
  rememberTick,
  showReportNumber,
  takeTick,
} from '../src/lib/legal'
import { LegalDocument } from '../src/components/legal/LegalDocument'

function memory() {
  const map = new Map<string, string>()
  return {
    setItem: (k: string, v: string) => void map.set(k, v),
    getItem: (k: string) => map.get(k) ?? null,
    removeItem: (k: string) => void map.delete(k),
  }
}

test('a tick is remembered once, then cleared', () => {
  const store = memory()
  assert.equal(takeTick(store), null)
  rememberTick(store)
  assert.equal(takeTick(store), LEGAL_VERSION)
  assert.equal(takeTick(store), null)
})

test('blocked storage never throws', () => {
  const broken = {
    setItem() {
      throw new Error('blocked')
    },
    getItem() {
      throw new Error('blocked')
    },
    removeItem() {
      throw new Error('blocked')
    },
  }
  assert.doesNotThrow(() => rememberTick(broken))
  assert.equal(takeTick(broken), null)
})

test('report numbers: 8 easy characters, evenly drawn, readable back', () => {
  const seen = new Set<string>()
  for (let i = 0; i < 500; i++) {
    const n = newReportNumber((len) =>
      crypto.getRandomValues(new Uint8Array(len)),
    )
    assert.match(n, /^[2-9A-HJKMNP-TV-Z]{8}$/)
    assert.ok(isReportNumber(n))
    seen.add(n)
  }
  assert.equal(seen.size, 500)
  // Bytes at or past the largest multiple of 30 (240) are skipped, not wrapped.
  let calls = 0
  const n = newReportNumber(() => {
    calls++
    return calls === 1
      ? new Uint8Array(16).fill(250)
      : new Uint8Array(16).fill(0)
  })
  assert.equal(n, '22222222')
  assert.equal(calls, 2)
})

test('people can quote a number in any common shape', () => {
  assert.equal(showReportNumber('7KQ2M9XD'), 'R-7KQ2M9XD')
  for (const text of ['R-7KQ2M9XD', 'r-7kq2m9xd', ' 7KQ2M9XD ', 'R 7KQ2M9XD'])
    assert.equal(parseReportNumber(text), '7KQ2M9XD', text)
  // A bare code that starts with R is not mistaken for the prefix.
  assert.equal(parseReportNumber('R2345678'), 'R2345678')
  for (const bad of ['', 'R-', '7KQ2M9X', '7KQ2M9XDD', '0KQ2M9XD', 'ILOU2345'])
    assert.equal(parseReportNumber(bad), null, bad)
})

test('a stored agreement reads back, and a different wording is not agreement', () => {
  const at = new Date('2026-12-27T00:00:00Z')
  const stored = readTermsAgreement({
    terms_schema_version: 1,
    version: 'v1',
    agreed_at: { toDate: () => at },
  })
  assert.deepEqual(stored, { version: 'v1', agreedAt: at })
  assert.ok(hasAgreedToCurrent(stored, 'v1'))
  assert.ok(!hasAgreedToCurrent(stored, 'v2'))
  assert.ok(!hasAgreedToCurrent(null))
  for (const bad of [
    null,
    {},
    { terms_schema_version: 2, version: 'v1', agreed_at: { toDate: () => at } },
    { terms_schema_version: 1, version: '', agreed_at: { toDate: () => at } },
    { terms_schema_version: 1, version: 'v1', agreed_at: 'yesterday' },
  ])
    assert.equal(readTermsAgreement(bad), null)
})

test('legal pages render the whole wording without a browser', () => {
  const html = (kind: LegalKind) =>
    renderToStaticMarkup(React.createElement(LegalDocument, { kind }))
  const terms = html('terms')
  const privacy = html('privacy')
  // Every numbered section, in order.
  assert.deepEqual(
    [...terms.matchAll(/<h2[^>]*>(\d+)\. /g)].map((m) => Number(m[1])),
    Array.from({ length: 21 }, (_, i) => i + 1),
  )
  assert.match(terms, /keep the item private\./)
  assert.equal(privacy.match(/<table/g)?.length, 3)
  assert.match(privacy, /href="https:\/\/tools\.google\.com\/dlpage\/gaoptout"/)
  assert.match(terms, /Effective date: December 30, 2026/)
  assert.match(privacy, /Effective date: January 2, 2027/)
  // No markup left unrendered, and no blank from the draft.
  for (const page of [terms, privacy]) {
    assert.doesNotMatch(page, /\*\*|\]\(|## |FILL IN|\| /)
  }
})

test('a placeholder wording cannot be built for main, but a pull request can', () => {
  const main = { GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'push' }
  const blocked = (env: Record<string, string>, t: string, p: string) =>
    legalNotReadyForDeploy(env, t, p) !== null
  assert.ok(blocked(main, 'draft', 'draft'))
  // Either document still being a placeholder is enough to stop it.
  assert.ok(blocked(main, '2027-01-15', 'draft'))
  assert.ok(blocked(main, 'draft', '2027-01-15'))
  assert.ok(
    blocked({ ...main, GITHUB_EVENT_NAME: 'schedule' }, 'draft', 'draft'),
  )
  const pr = { ...main, GITHUB_EVENT_NAME: 'pull_request' }
  assert.ok(!blocked(pr, 'draft', 'draft'))
  assert.ok(!blocked({ GITHUB_REF: 'refs/heads/other' }, 'draft', 'draft'))
  assert.ok(!blocked({}, 'draft', 'draft'))
  assert.ok(!blocked(main, '2027-01-15', '2027-01-15'))
})

test('a new version of either document is a new agreement', () => {
  const before = legalVersion('v1', 'v1')
  assert.ok(hasAgreedToCurrent({ version: before }, legalVersion('v1', 'v1')))
  assert.ok(!hasAgreedToCurrent({ version: before }, legalVersion('v2', 'v1')))
  assert.ok(!hasAgreedToCurrent({ version: before }, legalVersion('v1', 'v2')))
  // The stored version must fit the security rule's limit.
  assert.ok(legalVersion('2027-01-15', '2027-01-15').length <= 40)
  // The live pair too: a longer one is refused, so nobody could ever agree.
  assert.ok(LEGAL_VERSION.length <= 40)
})

// The wording of each document is pinned to its version. If you changed the
// text, set a new TERMS_VERSION or PRIVACY_VERSION in src/lib/legalVersion.ts (so
// everyone is asked to agree again) and update the pin here.
test('changing the wording needs a new version', () => {
  const pinned = {
    terms: ['2026-12-30', 'f275bad6cfd93072'],
    privacy: ['2027-01-02', '51cfdb94feb7b836'],
  }
  const actual = Object.fromEntries(
    (['terms', 'privacy'] as const).map((kind) => [
      kind,
      [
        kind === 'terms' ? TERMS_VERSION : PRIVACY_VERSION,
        createHash('sha256')
          .update(
            renderToStaticMarkup(React.createElement(LegalDocument, { kind })),
          )
          .digest('hex')
          .slice(0, 16),
      ],
    ]),
  )
  assert.deepEqual(actual, pinned)
})

test('signing in only to delete is remembered until it is switched off', () => {
  const store = memory()
  assert.equal(isDeleteOnly(store), false)
  setDeleteOnly(store, true)
  assert.equal(isDeleteOnly(store), true)
  assert.equal(isDeleteOnly(store), true)
  setDeleteOnly(store, false)
  assert.equal(isDeleteOnly(store), false)
})

test('the database rules accept every reason the report form offers', () => {
  const rules = readFileSync('firestore.rules', 'utf8')
  const list = REPORT_REASONS.map((r) => `'${r.value}'`).join(', ')
  assert.ok(rules.includes(`d.reason in [${list}]`))
})

test('removal requests: their own pool, and the time left of 48 hours', () => {
  assert.equal(reportRateKey(undefined, 'spam'), 'anonymous')
  assert.equal(reportRateKey('u1', 'intimate-image'), 'u1_intimate')
  const sent = '2027-01-01T00:00:00.000Z'
  const at = (hours: number) => Date.parse(sent) + hours * 3_600_000
  assert.equal(removalTimeLeft(sent, at(1.5)), '46h 30m left')
  assert.equal(removalTimeLeft(sent, at(50)), 'Overdue by 2h 0m')
  assert.equal(removalTimeLeft('', at(0)), null)
})

// The private repo's removal request alert (PR 277, AgentLemon-backups) looks
// for these names. Renaming one would silence the email, so tell it first.
test('the names the removal request email looks for stay put', () => {
  assert.ok(REPORT_REASONS.some((r) => r.value === 'intimate-image'))
  assert.equal(reportRateKey(undefined, 'intimate-image'), 'anonymous_intimate')
  const rules = readFileSync('firestore.rules', 'utf8')
  assert.ok(rules.includes('match /content_reports/{id}'))
  assert.ok(rules.includes("'createdAt'"))
  assert.ok(
    rules.includes("d.status in ['new', 'reviewing', 'actioned', 'dismissed']"),
  )
  const routes = readFileSync('src/router/routes.ts', 'utf8')
  assert.ok(routes.includes('/admin/content-reports'))
})
