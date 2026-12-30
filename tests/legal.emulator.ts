import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  type Firestore,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore'
import { LEGAL_VERSION } from '../src/lib/legal'

async function environment() {
  return initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
}

test('terms agreement: stored in the owner-only private document, server time only', async () => {
  const env = await environment()
  try {
    await env.clearFirestore()
    const alice = env.authenticatedContext('alice').firestore()
    const bob = env.authenticatedContext('bob').firestore()
    const anon = env.unauthenticatedContext().firestore()
    const ref = (db: Firestore, uid: string) =>
      doc(db, 'users', uid, 'private', 'terms_agreement')
    const valid = () => ({
      terms_schema_version: 1,
      version: LEGAL_VERSION,
      agreed_at: serverTimestamp(),
    })

    await assertSucceeds(setDoc(ref(alice, 'alice'), valid()))
    const stored = await assertSucceeds(getDoc(ref(alice, 'alice')))
    assert.equal(stored.get('version'), LEGAL_VERSION)
    // Agreeing again to newer wording replaces the record.
    await assertSucceeds(
      setDoc(ref(alice, 'alice'), { ...valid(), version: 'v2' }),
    )
    // Not backdated, not extra fields, not someone else's, not signed out.
    await assertFails(
      setDoc(ref(alice, 'alice'), {
        ...valid(),
        agreed_at: Timestamp.fromDate(new Date('2020-01-01')),
      }),
    )
    await assertFails(setDoc(ref(alice, 'alice'), { ...valid(), extra: 1 }))
    await assertFails(setDoc(ref(alice, 'alice'), { ...valid(), version: '' }))
    await assertFails(
      setDoc(ref(alice, 'alice'), { ...valid(), version: 'x'.repeat(41) }),
    )
    await assertFails(setDoc(ref(bob, 'alice'), valid()))
    await assertFails(setDoc(ref(anon, 'alice'), valid()))
    await assertFails(getDoc(ref(bob, 'alice')))
    await assertFails(getDoc(ref(anon, 'alice')))
    // The owner can remove it (account deletion).
    await assertSucceeds(deleteDoc(ref(alice, 'alice')))
    await assertFails(deleteDoc(ref(bob, 'alice')))
  } finally {
    await env.cleanup()
  }
})

async function writeReport(
  db: Firestore,
  id: string,
  override: Record<string, unknown> = {},
  key = 'anonymous',
) {
  const rateRef = doc(db, 'content_report_rate_limits', key)
  const reportRef = doc(db, 'content_reports', id)
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(rateRef)
    const previous = snapshot.data()
    const expired =
      typeof previous?.windowStartedAt?.toMillis === 'function' &&
      previous.windowStartedAt.toMillis() <= Date.now() - 60 * 60 * 1000
    transaction.set(reportRef, {
      reason: 'harmful',
      location: '/skills/some-skill',
      details: '',
      contactEmail: '',
      pagePath: '/report-content',
      createdAt: serverTimestamp(),
      status: 'new',
      ...(key.startsWith('anonymous')
        ? {}
        : { uid: key.replace('_intimate', '') }),
      ...override,
    })
    transaction.set(rateRef, {
      userKey: key,
      windowStartedAt:
        !previous || expired ? serverTimestamp() : previous.windowStartedAt,
      count: !previous || expired ? 1 : Number(previous.count) + 1,
      lastReportId: id,
    })
  })
}

test('content reports: anyone can send one, only admins read, numbers are the ids', async () => {
  const env = await environment()
  try {
    await env.clearFirestore()
    const anon = env.unauthenticatedContext().firestore()
    await assertSucceeds(writeReport(anon, '7KQ2M9XD'))
    await assertSucceeds(
      writeReport(anon, '3FGH4JKM', {
        reason: 'other',
        details: 'Long enough.',
      }),
    )
    // Bad number shapes (zero, lowercase, wrong length), bad fields, extra fields.
    for (const [id, override] of [
      ['0KQ2M9XD', {}],
      ['7kq2m9xd', {}],
      ['7KQ2M9X', {}],
      ['2222AAAA', { reason: 'nonsense' }],
      ['2222AAAB', { location: '  ' }],
      ['2222AAAC', { details: 'x'.repeat(2001) }],
      ['2222AAAD', { reason: 'other', details: 'short' }],
      ['2222AAAE', { extra: 'field' }],
      ['2222AAAF', { status: 'actioned' }],
      ['2222AAAG', { contactEmail: 'not an email' }],
      ['2222AAAH', { pagePath: 'no-slash' }],
      ['2222AAAJ', { uid: 'someone-else' }],
    ] as const)
      await assertFails(writeReport(anon, id, { ...override }), id)

    const member = env.authenticatedContext('member').firestore()
    await assertSucceeds(writeReport(member, '2222BBBB', {}, 'member'))
    // A signed-in person cannot report as another account.
    await assertFails(
      writeReport(member, '2222BBBC', { uid: 'other' }, 'member'),
    )
    await assertFails(writeReport(member, '2222BBBD', {}, 'anonymous'))

    // Nobody reads, lists, updates or deletes except an admin.
    await assertFails(getDoc(doc(anon, 'content_reports/7KQ2M9XD')))
    await assertFails(getDocs(collection(anon, 'content_reports')))
    await assertFails(getDoc(doc(member, 'content_reports/2222BBBB')))
    await assertFails(
      updateDoc(doc(member, 'content_reports/2222BBBB'), {
        status: 'dismissed',
        updatedAt: serverTimestamp(),
      }),
    )
    // The sender cannot rewrite a sent report by writing the same number again.
    await assertFails(writeReport(anon, '7KQ2M9XD', { details: 'changed' }))

    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'admins/admin'), {})
    })
    const admin = env.authenticatedContext('admin').firestore()
    await assertSucceeds(getDocs(collection(admin, 'content_reports')))
    await assertSucceeds(
      updateDoc(doc(admin, 'content_reports/7KQ2M9XD'), {
        status: 'reviewing',
        updatedAt: serverTimestamp(),
      }),
    )
    await assertFails(
      updateDoc(doc(admin, 'content_reports/7KQ2M9XD'), {
        status: 'nonsense',
        updatedAt: serverTimestamp(),
      }),
    )
    await assertFails(
      updateDoc(doc(admin, 'content_reports/7KQ2M9XD'), {
        details: 'rewritten',
        status: 'actioned',
        updatedAt: serverTimestamp(),
      }),
    )
  } finally {
    await env.cleanup()
  }
})

test('content reports: one hour allows 10 from the signed-out pool, then waits', async () => {
  const env = await environment()
  try {
    await env.clearFirestore()
    const anon = env.unauthenticatedContext().firestore()
    for (const letter of 'ABCDEFGHJK')
      await assertSucceeds(writeReport(anon, `2222222${letter}`))
    await assertFails(writeReport(anon, '22222ZZZ'))
    // A signed-in person has their own allowance, so the pool cannot shut them out.
    const member = env.authenticatedContext('member').firestore()
    await assertSucceeds(writeReport(member, '3333AAAA', {}, 'member'))
  } finally {
    await env.cleanup()
  }
})

test('content reports: an intimate image report needs a signature, the statement and an email, and has its own pool', async () => {
  const env = await environment()
  try {
    await env.clearFirestore()
    const anon = env.unauthenticatedContext().firestore()
    const full = {
      reason: 'intimate-image',
      signature: 'A Person',
      goodFaith: true,
      contactEmail: 'a@example.com',
    }
    const pool = 'anonymous_intimate'
    for (const [id, override] of [
      ['4444AAAA', { signature: '  ' }],
      ['4444AAAB', { goodFaith: false }],
      ['4444AAAC', { contactEmail: '' }],
    ] as const)
      await assertFails(
        writeReport(anon, id, { ...full, ...override }, pool),
        id,
      )
    // Missing altogether, and on a report that is not a removal request.
    await assertFails(
      writeReport(anon, '4444AAAD', { reason: 'intimate-image' }, pool),
    )
    await assertFails(writeReport(anon, '4444AAAE', { signature: 'A Person' }))
    // Neither pool accepts the other's reports.
    await assertFails(writeReport(anon, '4444AAAF', full))
    await assertFails(writeReport(anon, '4444AAAG', {}, pool))

    // The ordinary pool being full does not stop a removal request.
    for (const letter of 'ABCDEFGHJK')
      await assertSucceeds(writeReport(anon, `5555555${letter}`))
    await assertFails(writeReport(anon, '55555ZZZ'))
    for (const letter of 'ABCDEFGHJKMNPQRSTVWX')
      await assertSucceeds(writeReport(anon, `6666666${letter}`, full, pool))
    await assertFails(writeReport(anon, '66666ZZZ', full, pool))

    const member = env.authenticatedContext('member').firestore()
    await assertSucceeds(
      writeReport(member, '7777AAAA', full, 'member_intimate'),
    )
  } finally {
    await env.cleanup()
  }
})
