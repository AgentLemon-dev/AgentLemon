import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import { deleteApp, initializeApp, type App } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import {
  getFirestore,
  Timestamp,
  type Firestore,
} from 'firebase-admin/firestore'
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore'
import { emailHash, eraseAccount } from '../scripts/accountErasure'
import { processDeletions } from '../scripts/processAccountDeletions'
import { purgeDeleted } from '../scripts/purgeDeleted'
import {
  MAX_DELETED_ITEMS,
  MAX_LEFTOVERS,
  weeklyCleanup,
} from '../scripts/weeklyCleanup'

const ME = 'me-uid'
const OTHER = 'other-uid'

const live = (owner: string, extra = {}) => ({
  owner_uid: owner,
  visibility: 'public',
  review_status: 'approved',
  stats: { stars: 0, thumbs_up: 0, thumbs_down: 0 },
  ...extra,
})

async function exists(db: Firestore, path: string) {
  return (await db.doc(path).get()).exists
}

async function seed(db: Firestore, app: App) {
  const put = (path: string, data: object = {}) => db.doc(path).set(data)
  // Two people, and what each one owns.
  await put(`users/${ME}`, { handle: 'me-handle' })
  await put(`users/${OTHER}`, { handle: 'other-handle' })
  await put('handles/me-handle', { uid: ME })
  await put('handles/other-handle', { uid: OTHER })
  for (const name of [
    'account_privacy',
    'profile_details',
    'profile_about',
    'profile_saves',
    'liked',
    'profile_stacks',
    'connector_grants',
  ])
    await put(`${name}/${ME}`, { private: false })
  await put(`users/${ME}/private/stacks`)
  await put(`users/${ME}/chat_blocks/${OTHER}`)
  // My items, with old versions, a pending edit, votes and comments by the other person.
  await put(
    'skills/my-skill',
    live(ME, { stats: { thumbs_up: 1, thumbs_down: 0 } }),
  )
  await put('skill_edits/my-skill', { owner_uid: ME })
  await put('skill_versions/my-skill@1.0.0', { owner_uid: ME })
  await put('skill_versions/my-skill@1.1.0', { owner_uid: ME })
  await put(`skills/my-skill/votes/${OTHER}`, { value: 'up' })
  await put('skills/my-skill/comments/c1', {
    author_uid: OTHER,
    body: 'hello',
    deleted: false,
  })
  await put('safety_reviews/skill_my-skill', { owner_uid: ME })
  await put('agents/my-agent', {
    owner_uid: ME,
    visibility: 'private',
    review_status: 'pending',
    stats: { stars: 0 },
  })
  // The other person's items, which I voted on, starred, reported and commented on.
  await put(
    'skills/their-skill',
    live(OTHER, { stats: { thumbs_up: 2, thumbs_down: 1 } }),
  )
  await put(`skills/their-skill/votes/${ME}`, { value: 'up' })
  await put('skills/their-skill/votes/third', { value: 'up' })
  await put('skills/their-skill/comments/mine', {
    author_uid: ME,
    body: 'my words',
    deleted: false,
  })
  await put('skills/their-skill/comments/theirs', {
    author_uid: OTHER,
    body: 'keep me',
    deleted: false,
  })
  await put(`skills/their-skill/reports/${ME}`, { reason: 'spam' })
  await put('agents/their-agent', live(OTHER, { stats: { stars: 3 } }))
  await put(`agents/their-agent/votes/${ME}`, { value: 'up' })
  await put(`agents/their-agent/stars/${ME}`)
  // Follows both ways, rooms, bug report, company membership.
  await put(`users/${OTHER}/followers/${ME}`, {
    follower_uid: ME,
    target_uid: OTHER,
    status: 'active',
  })
  await put(`users/${ME}/followers/${OTHER}`, {
    follower_uid: OTHER,
    target_uid: ME,
    status: 'active',
  })
  await put('chat_rooms/general', { name: 'General' })
  await put('chat_rooms/general/messages/m1', {
    author_uid: ME,
    text: 'hi',
    deleted: false,
  })
  await put('chat_rooms/general/messages/m2', {
    author_uid: OTHER,
    text: 'yo',
    deleted: false,
  })
  await put(`chat_rooms/general/rate_limits/${ME}`)
  await put('bug_reports/b1', { uid: ME })
  await put(`enterprise_orgs/acme.com/members/${ME}`, { role: 'member' })
  await put('enterprise_orgs/acme.com/items/file1', {
    name: 'Company file',
    creator: 'someone',
  })
  await put(`users/${ME}/private/terms_agreement`, { version: '1' })
  await put('content_reports/ABCD2345', {
    uid: ME,
    contactEmail: 'me@example.com',
    signature: 'My Name',
    location: '/skills/their-skill',
    details: 'bad',
    status: 'new',
  })
  await put('content_reports/WXYZ2345', {
    uid: OTHER,
    contactEmail: '',
    location: '/skills/my-skill',
    details: 'about me',
    status: 'new',
  })
  await put(`content_report_rate_limits/${ME}`, { count: 1 })
  await put(`content_report_rate_limits/${ME}_intimate`, { count: 1 })
  await put('safety_reviews/skill_deleted-before', {
    owner_uid: ME,
    kind: 'skill',
    item_id: 'deleted-before',
  })
  await put(`safety_reviews/stack_${ME}_s1`, { owner_uid: ME })
  await put('review_requests/skill_deleted-before', { owner_uid: ME })
  await put('moderation_holds/skill_deleted-before', { owner_uid: ME })
  await put('moderation_state/verification', {
    verified: [
      'skill_my-skill',
      'skill_deleted-before',
      `stack_${ME}_s1`,
      'skill_their-skill',
    ],
    unverified: [],
  })
  await put('test_accounts/me@example.com', { mode: 'once' })
  await put(`enterprise_demos/${ME}`, { owner: ME })
  await put(`enterprise_demos/${ME}/items/i`, { name: 'x' })
  await put(`enterprise_demos/${OTHER}`, { owner: OTHER })
  await put('enterprise_demos/other-uid/invites/me@example.com', {
    email: 'me@example.com',
  })
  await put('councils/other-council', live(OTHER))
  await put(`councils/other-council/member_checks/${ME}/groups/0`, { n: 1 })
  await put(`chat_bans/${ME}`, { ends_at: null })
  await put(`account_deletions/${ME}`, {
    requested_at: Timestamp.fromMillis(1000),
  })
  await getAuth(app).createUser({ uid: ME, email: 'me@example.com' })
  await getAuth(app).createUser({ uid: OTHER, email: 'other@example.com' })
}

test('a run that stops while erasing a profile keeps the account private', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-order' }, 'order')
  const db = getFirestore(app)
  try {
    process.env.GCLOUD_PROJECT = 'demo-agentlemon-order'
    for (const name of ['account_privacy', 'profile_about', 'profile_stacks'])
      await db.doc(`${name}/${ME}`).set({ private: true })
    const real = db.doc.bind(db)
    db.doc = (path: string) => {
      const ref = real(path)
      if (path === `profile_about/${ME}`)
        ref.delete = async () => {
          throw new Error('stopped')
        }
      return ref
    }
    const result = await eraseAccount(db, getAuth(app), ME)
    assert.ok(result.problems.length > 0)
    assert.ok((await real(`account_privacy/${ME}`).get()).exists)
  } finally {
    await deleteApp(app)
  }
})

test('an account request erases the person and leaves everyone else alone', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-erase' }, 'erase')
  const db = getFirestore(app)
  const auth = getAuth(app)
  try {
    process.env.GCLOUD_PROJECT = 'demo-agentlemon-erase'
    await seed(db, app)

    // A practice run counts and changes nothing.
    const dry = await eraseAccount(db, auth, ME, { dryRun: true })
    assert.deepEqual(dry.problems, [])
    assert.ok(dry.report.skills === 1 && dry.report.votes === 2)
    assert.ok(await exists(db, 'skills/my-skill'))
    assert.ok(await exists(db, 'users/me-uid'))

    const t0 = Date.now()
    const pass1 = await processDeletions(db, auth, { now: () => t0 })
    assert.equal(pass1.erased, 1)
    assert.equal(pass1.finished, 0)
    assert.equal(pass1.failed, 0)
    // First pass: the sign-in is disabled, not yet deleted, and the request stays.
    assert.equal((await auth.getUser(ME)).disabled, true)
    assert.ok((await db.doc(`account_deletions/${ME}`).get()).get('erased_at'))
    // A token that still works for an hour writes something new in that hour.
    await db.doc('skills/revived').set(live(ME))
    // Too early for the second pass: nothing happens.
    const early = await processDeletions(db, auth, {
      now: () => t0 + 10 * 60_000,
    })
    assert.equal(early.finished + early.erased, 0)
    assert.ok(await exists(db, 'skills/revived'))
    const result = await processDeletions(db, auth, {
      now: () => t0 + 66 * 60_000,
    })
    assert.equal(result.finished, 1)
    assert.equal(result.failed, 0)
    assert.equal(await exists(db, 'skills/revived'), false)

    // Gone: the sign-in, the profile, the username, items with every old version.
    await assert.rejects(auth.getUser(ME))
    for (const path of [
      `users/${ME}`,
      `users/${ME}/private/stacks`,
      `users/${ME}/followers/${OTHER}`,
      'handles/me-handle',
      `profile_details/${ME}`,
      `profile_about/${ME}`,
      `connector_grants/${ME}`,
      'skills/my-skill',
      'skill_edits/my-skill',
      'skill_versions/my-skill@1.0.0',
      'skill_versions/my-skill@1.1.0',
      'skills/my-skill/comments/c1',
      `skills/my-skill/votes/${OTHER}`,
      'safety_reviews/skill_my-skill',
      'agents/my-agent',
      'skills/their-skill/comments/mine',
      `skills/their-skill/votes/${ME}`,
      `skills/their-skill/reports/${ME}`,
      `agents/their-agent/votes/${ME}`,
      `agents/their-agent/stars/${ME}`,
      `users/${OTHER}/followers/${ME}`,
      'chat_rooms/general/messages/m1',
      `chat_rooms/general/rate_limits/${ME}`,
      'bug_reports/b1',
      `enterprise_orgs/acme.com/members/${ME}`,
      `users/${OTHER}/chat_blocks/${ME}`,
      `account_deletions/${ME}`,
    ])
      assert.equal(await exists(db, path), false, `${path} should be gone`)

    // Kept: the other person, their votes, their words, and the company's file.
    for (const path of [
      `users/${OTHER}`,
      'handles/other-handle',
      'skills/their-skill',
      'skills/their-skill/votes/third',
      'skills/their-skill/comments/theirs',
      'agents/their-agent',
      'chat_rooms/general/messages/m2',
      'enterprise_orgs/acme.com/items/file1',
    ])
      assert.ok(await exists(db, path), `${path} should stay`)
    await auth.getUser(OTHER)

    // A report I filed stays, without me. A report about my item stays as it was.
    const mine = await db.doc('content_reports/ABCD2345').get()
    assert.equal(mine.get('uid'), undefined)
    assert.equal(mine.get('contactEmail'), '')
    assert.equal(mine.get('signature'), undefined)
    assert.equal(
      (await db.doc(`content_report_rate_limits/${ME}_intimate`).get()).exists,
      false,
    )
    assert.equal(mine.get('details'), 'bad')
    assert.equal(
      (await db.doc('content_reports/WXYZ2345').get()).get('uid'),
      OTHER,
    )

    const verification = (
      await db.doc('moderation_state/verification').get()
    ).get('verified')
    assert.deepEqual(verification, ['skill_their-skill'])

    // A chat ban stays, copied to a scrambled email; the account's own record goes.
    const banned = await db
      .doc(`chat_bans/${emailHash('me@example.com')}`)
      .get()
    assert.ok(banned.exists)
    assert.equal(banned.get('ends_at'), null)
    assert.equal(await exists(db, `chat_bans/${ME}`), false)
    assert.equal((await db.collection('chat_bans').get()).size, 1)

    // My vote no longer counts.
    assert.deepEqual((await db.doc('skills/their-skill').get()).get('stats'), {
      thumbs_up: 1,
      thumbs_down: 1,
    })
    assert.equal(
      (await db.doc('agents/their-agent').get()).get('stats.stars'),
      1,
    )

    // The public files rebuild: the live item's removal and the comment change are marked.
    assert.ok(await exists(db, 'export_sources/skills/changes/my-skill'))
    assert.ok(
      await exists(db, 'export_sources/comments/changes/skills_their-skill'),
    )
    assert.ok(
      await exists(db, 'export_sources/votes/changes/skills_their-skill'),
    )

    // Running it again changes nothing and does not fail.
    const again = await eraseAccount(db, auth, ME)
    assert.deepEqual(again.problems, [])
  } finally {
    await deleteApp(app)
  }
})

test('nothing is erased when the checks fail, admins are refused, and a taken username is left alone', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-guards' }, 'guards')
  const db = getFirestore(app)
  const auth = getAuth(app)
  try {
    const put = (path: string, data: object = {}) => db.doc(path).set(data)
    await getAuth(app).createUser({ uid: 'p1', email: 'p1@example.com' })
    await put('users/p1', { handle: 'p1-handle' })
    await put('human_checks/p1', { pass: 'practice-proof' })
    await put('handles/p1-handle', { uid: 'someone-else' })
    await put('skills/p1-skill', live('p1'))
    // The job may not be allowed to disable sign-ins: then it stops before any delete.
    const broken = {
      ...auth,
      getUser: auth.getUser.bind(auth),
      updateUser: async () => {
        throw Object.assign(new Error('secret detail'), {
          code: 'auth/insufficient-permission',
        })
      },
      revokeRefreshTokens: async () => {},
    } as unknown as typeof auth
    const stopped = await eraseAccount(db, broken, 'p1')
    assert.deepEqual(stopped.problems, [
      'sign-in check: auth/insufficient-permission',
    ])
    assert.ok(await exists(db, 'skills/p1-skill'))
    assert.ok(await exists(db, 'users/p1'))

    // With the permission, a username that is no longer theirs stays.
    const ok = await eraseAccount(db, auth, 'p1')
    assert.deepEqual(ok.problems, [])
    assert.equal(await exists(db, 'users/p1'), false)
    assert.equal(await exists(db, 'human_checks/p1'), false)
    assert.ok(await exists(db, 'handles/p1-handle'))

    // An admin is refused, whoever asks.
    await put('admins/boss', {})
    await getAuth(app).createUser({ uid: 'boss', email: 'boss@example.com' })
    await put('users/boss', { handle: 'boss' })
    await put('account_deletions/boss', { requested_at: Timestamp.now() })
    await put('account_deletions/p-stuck', {
      requested_at: Timestamp.fromMillis(1),
      failed_at: Timestamp.now(),
    })
    const result = await processDeletions(db, auth)
    assert.equal(result.failed, 0)
    assert.ok(await exists(db, 'users/boss'))
    assert.equal(
      (await db.doc('account_deletions/boss').get()).get('refused'),
      true,
    )
    assert.equal((await auth.getUser('boss')).disabled, false)
  } finally {
    await deleteApp(app)
  }
})

test('an address someone else takes mid-delete keeps its new item', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-race' }, 'race')
  const db = getFirestore(app)
  const auth = getAuth(app)
  try {
    const put = (path: string, data: object = {}) => db.doc(path).set(data)
    const mine = (id: string) => live('p1', { id })
    await auth.createUser({ uid: 'p1', email: 'p1@example.com' })
    await put('users/p1', { handle: 'p1-handle' })

    // Case 1: the item changed hands just before the transaction. Nothing of it goes.
    await put('skills/taken-early', mine('taken-early'))
    await put('skill_edits/taken-early', { owner_uid: 'p1' })
    const realTx = db.runTransaction.bind(db)
    let swapped = false
    ;(db as unknown as { runTransaction: unknown }).runTransaction = async (
      ...args: Parameters<typeof realTx>
    ) => {
      if (!swapped) {
        swapped = true
        await put('skills/taken-early', live('p2', { id: 'taken-early' }))
        await put('skills/taken-early/comments/c', {
          author_uid: 'x',
          body: 'keep',
          deleted: false,
        })
      }
      return realTx(...args)
    }
    // Case 2: the item is gone, the address is taken, then the subcollections are cleared.
    await put('skills/taken-late', mine('taken-late'))
    const realRecursive = db.recursiveDelete.bind(db)
    ;(db as unknown as { recursiveDelete: unknown }).recursiveDelete = async (
      ref:
        | FirebaseFirestore.DocumentReference
        | FirebaseFirestore.CollectionReference,
    ) => {
      if (
        ref.path.startsWith('skills/taken-late/') &&
        !(await exists(db, 'skills/taken-late'))
      )
        await put('skills/taken-late', live('p2', { id: 'taken-late' }))
      return realRecursive(ref)
    }
    await put('skills/taken-late/votes/someone', { value: 'up' })

    const result = await eraseAccount(db, auth, 'p1')
    assert.deepEqual(result.problems, [])
    assert.equal(
      (await db.doc('skills/taken-early').get()).get('owner_uid'),
      'p2',
    )
    assert.ok(await exists(db, 'skills/taken-early/comments/c'))
    assert.equal(
      (await db.doc('skills/taken-late').get()).get('owner_uid'),
      'p2',
    )
  } finally {
    await deleteApp(app)
  }
})

test('only an active chat ban is copied, and the longer one wins', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-bans' }, 'bans')
  const db = getFirestore(app)
  const auth = getAuth(app)
  try {
    const hour = 3_600_000
    await auth.createUser({ uid: 'x1', email: 'X1@example.com' })
    await auth.createUser({ uid: 'x2', email: 'x2@example.com' })
    await auth.createUser({ uid: 'x3', email: 'x3@example.com' })
    await db
      .doc('chat_bans/x1')
      .set({ ends_at: Timestamp.fromMillis(Date.now() - hour) })
    await db
      .doc('chat_bans/x2')
      .set({ ends_at: Timestamp.fromMillis(Date.now() + hour) })
    await db
      .doc(`chat_bans/${emailHash('x2@example.com')}`)
      .set({ ends_at: Timestamp.fromMillis(Date.now() + 5 * hour) })
    await db.doc('chat_bans/x3').set({ ends_at: null })
    await db
      .doc(`chat_bans/${emailHash('x3@example.com')}`)
      .set({ ends_at: Timestamp.fromMillis(Date.now() + hour) })
    for (const uid of ['x1', 'x2', 'x3']) await eraseAccount(db, auth, uid)
    assert.equal(
      await exists(db, `chat_bans/${emailHash('x1@example.com')}`),
      false,
    )
    const x2 = await db.doc(`chat_bans/${emailHash('x2@example.com')}`).get()
    assert.ok(x2.get('ends_at').toMillis() > Date.now() + 4 * hour)
    assert.equal(
      (await db.doc(`chat_bans/${emailHash('x3@example.com')}`).get()).get(
        'ends_at',
      ),
      null,
    )
    // The second pass leaves the copy alone.
    await eraseAccount(db, auth, 'x3', { final: true })
    assert.ok(await exists(db, `chat_bans/${emailHash('x3@example.com')}`))
  } finally {
    await deleteApp(app)
  }
})

test('a failed chat ban step cannot lose the ban', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-banfail' }, 'banfail')
  const db = getFirestore(app)
  const auth = getAuth(app)
  try {
    await auth.createUser({ uid: 'b1', email: 'B1@example.com' })
    await auth.createUser({ uid: 'b2', email: 'b2@example.com' })
    await db.doc('chat_bans/b1').set({ ends_at: null })
    await db
      .doc('chat_bans/b2')
      .set({ ends_at: Timestamp.fromMillis(Date.now() - 1000) })
    // The first attempt fails inside the ban step.
    const realTx = db.runTransaction.bind(db)
    let failed = false
    ;(db as unknown as { runTransaction: unknown }).runTransaction = async (
      ...args: Parameters<typeof realTx>
    ) => {
      if (!failed) {
        failed = true
        throw Object.assign(new Error('brief outage'), { code: 'unavailable' })
      }
      return realTx(...args)
    }
    const first = await eraseAccount(db, auth, 'b1')
    assert.ok(first.problems.some((p) => p.startsWith('chat ban')))
    assert.ok(
      await exists(db, 'chat_bans/b1'),
      'the ban must survive a failed copy',
    )
    // The retry copies it, then removes the account's own record.
    const retry = await eraseAccount(db, auth, 'b1')
    assert.deepEqual(retry.problems, [])
    assert.ok(await exists(db, `chat_bans/${emailHash('b1@example.com')}`))
    assert.equal(await exists(db, 'chat_bans/b1'), false)
    // An expired ban is not copied, and its record is removed.
    await eraseAccount(db, auth, 'b2')
    assert.equal(
      await exists(db, `chat_bans/${emailHash('b2@example.com')}`),
      false,
    )
    assert.equal(await exists(db, 'chat_bans/b2'), false)
  } finally {
    await deleteApp(app)
  }
})

test('the cleanup finds leftovers of old deletions and counts before it changes anything', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-purge' }, 'purge')
  const db = getFirestore(app)
  try {
    const put = (path: string, data: object = {}) => db.doc(path).set(data)
    await put('skills/kept', live('a'))
    await put('skill_versions/kept@1.0.0', { owner_uid: 'a' })
    await put('skills/kept/comments/hidden', {
      author_uid: 'b',
      body: 'old words',
      deleted: true,
    })
    await put('skills/kept/comments/shown', {
      author_uid: 'b',
      body: 'visible',
      deleted: false,
    })
    // The item was deleted, and its pieces were not.
    await put('skill_versions/gone@1.0.0', { owner_uid: 'a' })
    await put('agent_versions/gone-agent@0.1.0', { owner_uid: 'a' })
    await put('skills/gone/comments/c', {
      author_uid: 'b',
      body: 'x',
      deleted: false,
    })
    await put('safety_reviews/skill_gone', { owner_uid: 'a' })
    // The id was reused by someone else.
    await put('skills/reused', live('c'))
    await put('skill_versions/reused@1.0.0', { owner_uid: 'a' })

    const dry = await purgeDeleted(db, { apply: false })
    assert.equal(dry['skill_versions'], 2)
    assert.equal(dry['hidden comments that still hold text'], 1)
    assert.ok(await exists(db, 'skill_versions/gone@1.0.0'))

    await purgeDeleted(db, { apply: true })
    assert.equal(await exists(db, 'skill_versions/gone@1.0.0'), false)
    assert.equal(await exists(db, 'skill_versions/reused@1.0.0'), false)
    assert.equal(await exists(db, 'agent_versions/gone-agent@0.1.0'), false)
    assert.equal(await exists(db, 'skills/gone/comments/c'), false)
    assert.equal(await exists(db, 'safety_reviews/skill_gone'), false)
    assert.ok(await exists(db, 'skill_versions/kept@1.0.0'))
    assert.equal(
      (await db.doc('skills/kept/comments/hidden').get()).get('body'),
      '',
    )
    assert.equal(
      (await db.doc('skills/kept/comments/shown').get()).get('body'),
      'visible',
    )
    assert.deepEqual(await purgeDeleted(db, { apply: true }), {})
  } finally {
    await deleteApp(app)
  }
})

test('rules: one recent request per person; a deleted comment loses its words', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon-delete-rules',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    const now = Math.floor(Date.now() / 1000)
    const as = (uid: string, authTime: number) =>
      env.authenticatedContext(uid, { auth_time: authTime }).firestore()
    const fresh = as('me', now - 30)
    await assertSucceeds(
      setDoc(doc(fresh, 'account_deletions/me'), {
        requested_at: serverTimestamp(),
      }),
    )
    // Not someone else's account, not an old sign-in, no extra fields, no reading others.
    await assertFails(
      setDoc(doc(as('other', now), 'account_deletions/me'), {
        requested_at: serverTimestamp(),
      }),
    )
    await assertFails(
      setDoc(doc(as('late', now - 3600), 'account_deletions/late'), {
        requested_at: serverTimestamp(),
      }),
    )
    await assertFails(
      setDoc(doc(as('x', now), 'account_deletions/x'), {
        requested_at: serverTimestamp(),
        note: 'hi',
      }),
    )
    await assertFails(
      updateDoc(doc(fresh, 'account_deletions/me'), {
        requested_at: serverTimestamp(),
      }),
    )
    await assertFails(
      setDoc(doc(as('x2', now), 'account_deletions/x2'), {
        requested_at: new Date(),
      }),
    )

    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'admins/boss'), {})
    })
    await assertFails(
      setDoc(doc(as('boss', now), 'account_deletions/boss'), {
        requested_at: serverTimestamp(),
      }),
    )

    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore()
      await setDoc(doc(db, 'skills/s'), {
        owner_uid: 'o',
        visibility: 'private',
        review_status: 'pending',
      })
      await setDoc(doc(db, 'skills/s/comments/c'), {
        author_uid: 'me',
        body: 'words',
        deleted: false,
      })
    })
    const comment = doc(fresh, 'skills/s/comments/c')
    await assertFails(updateDoc(comment, { deleted: true }))
    await assertFails(updateDoc(comment, { deleted: true, body: 'still here' }))
    await assertSucceeds(updateDoc(comment, { deleted: true, body: '' }))
  } finally {
    await env.cleanup()
  }
})

test('erased account ids are listed, and a restored copy is erased again', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-list' }, 'list')
  const db = getFirestore(app)
  const auth = getAuth(app)
  const put = (path: string, data: object = {}) => db.doc(path).set(data)
  const listed = db.doc('deleted_accounts/p1')
  try {
    process.env.GCLOUD_PROJECT = 'demo-agentlemon-list'
    await auth.createUser({ uid: 'p1', email: 'p1@example.com' })
    await put('users/p1', { handle: 'p1-handle' })
    await put('account_deletions/p1', { requested_at: Timestamp.now() })

    await processDeletions(db, auth, { dryRun: true })
    assert.equal((await listed.get()).exists, false)

    const t0 = Date.now()
    await processDeletions(db, auth, { now: () => t0 })
    // The id is the only thing kept: the document has no fields.
    assert.deepEqual((await listed.get()).data(), {})
    await processDeletions(db, auth, { now: () => t0 + 66 * 60_000 })
    assert.ok((await listed.get()).exists)
    await assert.rejects(auth.getUser('p1'))

    // What a restore brings back: the data, a disabled sign-in, a new request,
    // and, from an older backup, a freeze that had since been lifted.
    await auth.createUser({
      uid: 'p1',
      email: 'p1@example.com',
      disabled: true,
    })
    await put('users/p1', { handle: 'p1-handle' })
    await put('skills/p1-skill', live('p1'))
    await put('frozen_accounts/p1')
    await put('account_deletions/p1', { requested_at: Timestamp.now() })
    const t1 = t0 + 100 * 60_000
    const first = await processDeletions(db, auth, { now: () => t1 })
    assert.equal(first.erased, 1)
    const last = await processDeletions(db, auth, {
      now: () => t1 + 66 * 60_000,
    })
    assert.equal(last.finished, 1)
    assert.equal(await exists(db, 'users/p1'), false)
    assert.equal(await exists(db, 'skills/p1-skill'), false)
    await assert.rejects(auth.getUser('p1'))

    // A frozen account that was never deleted still waits.
    await auth.createUser({ uid: 'p2' })
    await put('users/p2')
    await put('frozen_accounts/p2')
    await put('account_deletions/p2', { requested_at: Timestamp.now() })
    await processDeletions(db, auth, { now: () => t1 })
    assert.ok(await exists(db, 'users/p2'))
    assert.equal(await exists(db, 'deleted_accounts/p2'), false)
  } finally {
    await deleteApp(app)
  }
})

test('browsers cannot read or write the list of deleted accounts', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon-listrules',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    const db = env.authenticatedContext('p1').firestore()
    await assertFails(getDoc(doc(db, 'deleted_accounts/p1')))
    await assertFails(setDoc(doc(db, 'deleted_accounts/p1'), {}))
    await assertFails(deleteDoc(doc(db, 'deleted_accounts/p1')))
  } finally {
    await env.cleanup()
  }
})

test('the weekly cleanup deletes a normal amount and stops at an unusual one', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-weekly' }, 'weekly')
  const db = getFirestore(app)
  const put = (path: string, data: object = {}) => db.doc(path).set(data)
  try {
    await put('skill_versions/gone@1.0.0', { owner_uid: 'a' })
    // A practice run counts and keeps.
    const dry = await weeklyCleanup(db, { dryRun: true })
    assert.deepEqual(dry, { found: { skill_versions: 1 }, stopped: false })
    assert.ok(await exists(db, 'skill_versions/gone@1.0.0'))
    assert.equal((await weeklyCleanup(db)).stopped, false)
    assert.equal(await exists(db, 'skill_versions/gone@1.0.0'), false)

    for (let i = 0; i <= MAX_LEFTOVERS; i++)
      await put(`skill_versions/gone${i}@1.0.0`, { owner_uid: 'a' })
    assert.equal((await weeklyCleanup(db)).stopped, true)
    assert.ok(await exists(db, 'skill_versions/gone0@1.0.0'))
    await purgeDeleted(db, { apply: true })

    for (let i = 0; i <= MAX_DELETED_ITEMS; i++)
      await put(`councils/ghost${i}/votes/x`)
    assert.equal((await weeklyCleanup(db)).stopped, true)
    assert.ok(await exists(db, 'councils/ghost0/votes/x'))
  } finally {
    await deleteApp(app)
  }
})

test('versions of starter items are never swept', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-starter' }, 'starter')
  const db = getFirestore(app)
  const put = (path: string, data: object = {}) => db.doc(path).set(data)
  try {
    await put('official_account/current', { uid: 'official' })
    // Half way through the move, in both directions, and a seed version alone.
    await put('agents/moved', live('official'))
    await put('agent_versions/moved@1.0.0', { owner_uid: 'agentforge' })
    await put('agents/undone', live('agentforge'))
    await put('agent_versions/undone@2.0.0', { owner_uid: 'official' })
    await put('skill_versions/seed@1.0.0', { owner_uid: 'agentforge' })
    assert.deepEqual(await purgeDeleted(db, { apply: true }), {})
  } finally {
    await deleteApp(app)
  }
})

test('the sweep keeps holds, and never removes an item published while it runs', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-holds' }, 'holds')
  const db = getFirestore(app)
  const put = (path: string, data: object = {}) => db.doc(path).set(data)
  try {
    // Deleted by its owner while held: the hold and its reports stay.
    await put('moderation_holds/skill_held', { owner_uid: 'a' })
    await put('skills/held/reports/x')
    await put('skills/held/votes/x')
    await purgeDeleted(db, { apply: true })
    assert.ok(await exists(db, 'moderation_holds/skill_held'))
    assert.ok(await exists(db, 'skills/held/reports/x'))
    assert.equal(await exists(db, 'skills/held/votes/x'), false)
    assert.deepEqual(await purgeDeleted(db, { apply: true }), {})

    // Published at a ghost's address just as its leftovers are being removed.
    await put('skills/back/votes/x')
    const real = db.recursiveDelete.bind(db)
    ;(db as unknown as { recursiveDelete: unknown }).recursiveDelete = async (
      ref: FirebaseFirestore.CollectionReference,
    ) => {
      await put('skills/back', live('b'))
      return real(ref)
    }
    await purgeDeleted(db, { apply: true })
    assert.ok(await exists(db, 'skills/back'))
  } finally {
    await deleteApp(app)
  }
})
