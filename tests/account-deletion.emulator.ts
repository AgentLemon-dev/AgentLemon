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
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore'
import { eraseAccount } from '../scripts/accountErasure'
import { processDeletions } from '../scripts/processAccountDeletions'
import { purgeDeleted } from '../scripts/purgeDeleted'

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
    'profile_saves',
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
  await put(`account_deletions/${ME}`, {})
  await getAuth(app).createUser({ uid: ME, email: 'me@example.com' })
  await getAuth(app).createUser({ uid: OTHER, email: 'other@example.com' })
}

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

    const result = await processDeletions(db, auth)
    assert.equal(result.finished, 1)
    assert.equal(result.failed, 0)

    // Gone: the sign-in, the profile, the username, items with every old version.
    await assert.rejects(auth.getUser(ME))
    for (const path of [
      `users/${ME}`,
      `users/${ME}/private/stacks`,
      `users/${ME}/followers/${OTHER}`,
      'handles/me-handle',
      `profile_details/${ME}`,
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
    assert.equal(mine.get('details'), 'bad')
    assert.equal(
      (await db.doc('content_reports/WXYZ2345').get()).get('uid'),
      OTHER,
    )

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
