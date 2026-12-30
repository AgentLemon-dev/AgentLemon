import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import { Firestore } from 'firebase-admin/firestore'
import {
  FRESH_CHANGE_MS,
  itemsChanged,
  runWatch,
} from '../scripts/moderationWatch'
import { hidePulledCopies } from '../scripts/pulledCopies'

const PROJECT = 'demo-agentlemon'
const OLD = '2026-01-01T00:00:00.000Z'
const report = () => ({
  reason: 'spam',
  note: null,
  created_at: serverTimestamp(),
  updated_at: serverTimestamp(),
})
const item = (visibility: string, review_status: string) => ({
  owner_uid: 'alice',
  visibility,
  review_status,
})

async function setup() {
  const env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  await env.clearFirestore()
  await env.withSecurityRulesDisabled(async (context) => {
    const fs = context.firestore()
    await setDoc(doc(fs, 'admins/admin'), {})
    await setDoc(doc(fs, 'councils/live'), item('public', 'approved'))
    await setDoc(doc(fs, 'councils/hidden'), item('private', 'pending'))
    await setDoc(doc(fs, 'agents/live'), item('public', 'approved'))
  })
  const as = (uid: string, verified = true) =>
    env.authenticatedContext(uid, { email_verified: verified }).firestore()
  return { env, as }
}

test('reports need a confirmed email, on every kind of item', async () => {
  const { env, as } = await setup()
  try {
    for (const path of ['councils/live', 'agents/live'])
      await assertFails(
        setDoc(doc(as('bob', false), `${path}/reports/bob`), report()),
      )
    await assertSucceeds(
      setDoc(doc(as('bob'), 'councils/live/reports/bob'), report()),
    )
    await assertSucceeds(
      setDoc(doc(as('bob'), 'agents/live/reports/bob'), report()),
    )
  } finally {
    await env.cleanup()
  }
})

test('council reports follow the agent and skill report rules', async () => {
  const { env, as } = await setup()
  try {
    // Owners cannot report their own council, nobody reports for someone else,
    // and a council a person cannot read cannot be reported.
    await assertFails(
      setDoc(doc(as('alice'), 'councils/live/reports/alice'), report()),
    )
    await assertFails(
      setDoc(doc(as('bob'), 'councils/live/reports/carol'), report()),
    )
    await assertFails(
      setDoc(doc(as('bob'), 'councils/hidden/reports/bob'), report()),
    )
    await assertFails(
      setDoc(
        doc(
          env.unauthenticatedContext().firestore(),
          'councils/live/reports/x',
        ),
        report(),
      ),
    )
    await assertSucceeds(
      setDoc(doc(as('bob'), 'councils/live/reports/bob'), report()),
    )
    // Reporters read only their own report; admins list and delete.
    await assertSucceeds(getDoc(doc(as('bob'), 'councils/live/reports/bob')))
    await assertFails(getDoc(doc(as('carol'), 'councils/live/reports/bob')))
    await assertSucceeds(
      getDocs(
        query(collection(as('admin'), 'councils/live/reports'), limit(10)),
      ),
    )
    await assertFails(
      getDocs(
        query(collection(as('carol'), 'councils/live/reports'), limit(10)),
      ),
    )
    await assertSucceeds(
      deleteDoc(doc(as('admin'), 'councils/live/reports/bob')),
    )
  } finally {
    await env.cleanup()
  }
})

test('only the watcher writes holds; owners and admins read them', async () => {
  const { env, as } = await setup()
  try {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'moderation_holds/skill_live'), {
        kind: 'skill',
        item_id: 'live',
        owner_uid: 'alice',
        report_count: 3,
      })
    })
    for (const uid of ['alice', 'admin', 'bob'])
      await assertFails(
        setDoc(doc(as(uid), 'moderation_holds/skill_new'), {
          kind: 'skill',
          item_id: 'new',
          owner_uid: uid,
          report_count: 3,
        }),
      )
    await assertSucceeds(
      getDoc(doc(as('alice'), 'moderation_holds/skill_live')),
    )
    await assertSucceeds(
      getDoc(doc(as('admin'), 'moderation_holds/skill_live')),
    )
    await assertFails(getDoc(doc(as('bob'), 'moderation_holds/skill_live')))
    await assertFails(
      deleteDoc(doc(as('alice'), 'moderation_holds/skill_live')),
    )
    await assertFails(
      getDoc(doc(as('admin'), 'moderation_state/reports_watch')),
    )
    await assertSucceeds(
      deleteDoc(doc(as('admin'), 'moderation_holds/skill_live')),
    )
  } finally {
    await env.cleanup()
  }
})

test('the watcher hides an item at 3 reports and touches nothing else', async () => {
  const { env } = await setup()
  const db = new Firestore({ projectId: PROJECT })
  const when = (minutes: number) => new Date(Date.parse(OLD) + minutes * 60_000)
  try {
    await env.withSecurityRulesDisabled(async (context) => {
      const fs = context.firestore()
      await setDoc(doc(fs, 'skills/hot'), item('public', 'approved'))
      await setDoc(doc(fs, 'skills/warm'), item('public', 'approved'))
      await setDoc(doc(fs, 'skills/draft'), item('public', 'pending'))
      for (const [path, reporters] of [
        ['skills/hot', ['a', 'b', 'c']],
        ['skills/warm', ['a', 'b']],
        ['skills/draft', ['a', 'b', 'c', 'd']],
        ['councils/live', ['a', 'b', 'c']],
      ] as const)
        for (const [index, uid] of reporters.entries())
          await setDoc(doc(fs, `${path}/reports/${uid}`), {
            reason: index === 0 ? 'harmful' : 'spam',
            note: null,
            created_at: when(index),
            updated_at: when(index),
          })
    })

    assert.equal(await runWatch(db), 2)
    const status = async (path: string) =>
      (await db.doc(path).get()).get('review_status')
    assert.equal(await status('skills/hot'), 'pending')
    assert.equal(await status('councils/live'), 'pending')
    assert.equal(await status('skills/warm'), 'approved')
    assert.equal(await status('skills/draft'), 'pending')
    assert.equal(
      (await db.doc('agents/live').get()).get('review_status'),
      'approved',
    )

    const hold = await db.doc('moderation_holds/skill_hot').get()
    assert.equal(hold.get('report_count'), 3)
    assert.equal(hold.get('owner_uid'), 'alice')
    assert.deepEqual(hold.get('reasons'), { harmful: 1, spam: 2 })
    assert.equal(
      (await db.doc('moderation_holds/skill_warm').get()).exists,
      false,
    )
    assert.equal(
      (await db.doc('moderation_holds/skill_draft').get()).exists,
      false,
    )
    // The export marker is how the hourly export learns of the takedown.
    assert.equal(
      (await db.doc('export_sources/skills/changes/hot').get()).exists,
      true,
    )
    assert.equal(
      (await db.doc('export_sources/councils/changes/live').get()).exists,
      true,
    )

    // Nothing new since the cursor: a second run does nothing.
    assert.equal(await runWatch(db), 0)

    // A third report on the warm skill holds it on the next run.
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'skills/warm/reports/c'), {
        reason: 'other',
        note: null,
        created_at: when(60),
        updated_at: when(60),
      })
    })
    assert.equal(await runWatch(db), 1)
    assert.equal(await status('skills/warm'), 'pending')
  } finally {
    await env.cleanup()
  }
})

test('shared copies of a pulled item go private, and nothing else does', async () => {
  const { env } = await setup()
  const db = new Firestore({ projectId: PROJECT })
  const copy = (source: string, council?: string) => ({
    source,
    version: '1.0.0',
    name: 'Copy',
    author: 'someone',
    follow: true,
    saved_at: OLD,
    ...(council ? { council } : {}),
  })
  const record = (copies: object) => ({
    saved_copies_schema_version: 1,
    copies,
    updated_at: OLD,
  })
  const owned = (
    owner_uid: string,
    visibility: string,
    review_status = 'pending',
  ) => ({ owner_uid, visibility, review_status })
  try {
    await env.withSecurityRulesDisabled(async (context) => {
      const fs = context.firestore()
      const put = (path: string, value: object) => setDoc(doc(fs, path), value)
      for (const uid of ['alice', 'bob', 'carol']) await put(`users/${uid}`, {})
      await put('skills/published', owned('alice', 'public', 'approved'))
      await put('skill_edits/published', owned('alice', 'public'))
      await put('agents/friends', owned('alice', 'friends'))
      await put('agents/mine', owned('alice', 'private'))
      await put('agents/clean', owned('alice', 'friends'))
      await put('councils/runs-it', owned('alice', 'friends'))
      await put('skills/bobs', owned('bob', 'public', 'approved'))
      await put(
        'users/alice/private/saved_copies',
        record({
          'skill:published': copy('skill:bad'),
          'agent:friends': copy('agent:bad'),
          'agent:mine': copy('agent:bad'),
          'agent:clean': copy('agent:fine'),
          'council:runs-it': copy('council:bad'),
        }),
      )
      // Carol lists an item that is Bob's: her record cannot hide it.
      await put(
        'users/carol/private/saved_copies',
        record({ 'skill:bobs': copy('skill:bad') }),
      )
    })
    assert.deepEqual(await hidePulledCopies(db), {
      hidden: 0,
      published: 0,
      failed: 0,
    })
    await db.doc('pulled_items/current').set({
      keys: ['skill:bad', 'agent:bad', 'council:bad'],
      updated_at: new Date().toISOString(),
    })
    // Long after the last change, the run does not look at anyone's record,
    // except in the daily pass.
    const tomorrow = (hour: number, minute: number) =>
      new Date(Date.now() + 86_400_000).setUTCHours(hour, minute, 0, 0)
    assert.deepEqual(await hidePulledCopies(db, tomorrow(15, 0)), {
      hidden: 0,
      published: 0,
      failed: 0,
    })
    assert.deepEqual(await hidePulledCopies(db, tomorrow(9, 3)), {
      hidden: 3,
      published: 1,
      failed: 0,
    })
    const seen = async (path: string) =>
      (await db.doc(path).get()).get('visibility')
    for (const path of [
      'skills/published',
      'agents/friends',
      'councils/runs-it',
    ])
      assert.equal(await seen(path), 'private', path)
    assert.equal(await seen('agents/clean'), 'friends')
    assert.equal(await seen('skills/bobs'), 'public')
    assert.equal((await db.doc('skill_edits/published').get()).exists, false)
    assert.equal(
      (await db.doc('export_sources/skills/changes/published').get()).exists,
      true,
    )
    assert.deepEqual(await hidePulledCopies(db), {
      hidden: 0,
      published: 0,
      failed: 0,
    })
  } finally {
    await db.terminate()
    await env.cleanup()
  }
})

test('one write failing does not leave the next person shared', async () => {
  const { env } = await setup()
  const db = new Firestore({ projectId: PROJECT })
  try {
    for (const uid of ['alice', 'bob']) {
      await db.doc(`users/${uid}`).set({})
      await db
        .doc(`agents/${uid}-copy`)
        .set({ owner_uid: uid, visibility: 'friends' })
      await db.doc(`users/${uid}/private/saved_copies`).set({
        saved_copies_schema_version: 1,
        copies: {
          [`agent:${uid}-copy`]: {
            source: 'agent:bad',
            version: '1.0.0',
            name: 'Copy',
            author: 'someone',
            follow: true,
            saved_at: OLD,
          },
        },
        updated_at: OLD,
      })
    }
    await db
      .doc('pulled_items/current')
      .set({ keys: ['agent:bad'], updated_at: new Date().toISOString() })
    const real = db.runTransaction.bind(db)
    let first = true
    db.runTransaction = ((work: Parameters<typeof real>[0]) => {
      if (!first) return real(work)
      first = false
      return Promise.reject(new Error('write failed'))
    }) as typeof db.runTransaction
    assert.deepEqual(await hidePulledCopies(db), {
      hidden: 1,
      published: 0,
      failed: 1,
    })
    assert.equal(
      (await db.doc('agents/bob-copy').get()).get('visibility'),
      'private',
    )
    // The next run picks up the one that failed.
    assert.equal((await hidePulledCopies(db)).hidden, 1)
  } finally {
    await db.terminate()
    await env.cleanup()
  }
})

test('a fresh item change starts a rebuild; likes and old markers do not', async () => {
  const { env } = await setup()
  const db = new Firestore({ projectId: PROJECT })
  try {
    assert.equal(await itemsChanged(db), false)
    await db.doc('export_sources/votes/changes/skill_a').set({ revision: '1' })
    assert.equal(await itemsChanged(db), false)
    await db.doc('export_sources/skills/changes/a').set({ revision: '1' })
    assert.equal(await itemsChanged(db), true)
    assert.equal(
      await itemsChanged(db, Date.now() + FRESH_CHANGE_MS + 60_000),
      false,
    )
  } finally {
    await db.terminate()
    await env.cleanup()
  }
})
