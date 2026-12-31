// A vote left behind by a deleted item must not jam the item published at the
// same address afterwards (scripts/staleVotes.ts).
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import { deleteApp, initializeApp } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import type { Firestore as ClientFirestore } from 'firebase/firestore'
import { purgeDeleted } from '../scripts/purgeDeleted'
import { dropStaleVotes } from '../scripts/staleVotes'
import { castVote } from '../src/services/ratings'

const PROJECT = 'demo-agentlemon-stale'
const VOTER = 'voter'

const item = (stats: object) => ({
  owner_uid: 'owner',
  visibility: 'public',
  review_status: 'approved',
  stats,
})
const zero = { thumbs_up: 0, thumbs_down: 0 }
const at = { created_at: new Date(), updated_at: new Date() }

async function withDb(
  run: (db: Firestore, client: ClientFirestore) => Promise<void>,
) {
  const env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  await env.clearFirestore()
  const app = initializeApp({ projectId: PROJECT }, 'stale')
  const client = env
    .authenticatedContext(VOTER, { email_verified: true })
    .firestore() as unknown as ClientFirestore
  try {
    await run(getFirestore(app), client)
  } finally {
    await deleteApp(app)
    await env.cleanup()
  }
}

/** Likes an item, deletes it and publishes it again, as the site does. */
async function republish(db: Firestore, path: string, value = 'up') {
  await db.doc(path).set(item(zero))
  await db.doc(`${path}/votes/${VOTER}`).set({ ...at, value })
  await db.doc(`liked/${VOTER}`).set({ items: ['skill:test-1', 'skill:other'] })
  await db.doc(path).delete()
  await db.doc(path).set(item(zero))
}

const has = async (db: Firestore, path: string) =>
  (await db.doc(path).get()).exists

test('an old like jams the new item until it is swept', () =>
  withDb(async (db, client) => {
    await republish(db, 'skills/test-1')
    // The bug: taking the like back would make the count negative.
    await assert.rejects(castVote(client, 'skill', 'test-1', VOTER, 'up'))

    assert.equal(await dropStaleVotes(db, 'skills', 'test-1'), 1)
    assert.equal(await has(db, `skills/test-1/votes/${VOTER}`), false)
    assert.deepEqual((await db.doc(`liked/${VOTER}`).get()).get('items'), [
      'skill:other',
    ])
    const result = await assertSucceeds(
      castVote(client, 'skill', 'test-1', VOTER, 'up'),
    )
    assert.equal(result.thumbs_up, 1)
  }))

test('votes that the count includes are never removed', () =>
  withDb(async (db) => {
    // A restored backup writes items and votes afresh, so a real vote can
    // look older than its item. The count proves it belongs.
    await db.doc('skills/kept/votes/a').set({ ...at, value: 'up' })
    await db.doc('skills/kept/votes/b').set({ ...at, value: 'down' })
    await db.doc('skills/kept').set(item({ thumbs_up: 1, thumbs_down: 1 }))
    assert.equal(await dropStaleVotes(db, 'skills', 'kept'), 0)
    assert.ok(await has(db, 'skills/kept/votes/a'))
    assert.ok(await has(db, 'skills/kept/votes/b'))
  }))

test('only the old vote goes when new people have voted since', () =>
  withDb(async (db) => {
    await republish(db, 'skills/test-1')
    await db.doc('skills/test-1/votes/new').set({ ...at, value: 'up' })
    await db.doc('skills/test-1').update({ 'stats.thumbs_up': 1 })
    assert.equal(await dropStaleVotes(db, 'skills', 'test-1'), 1)
    assert.ok(await has(db, 'skills/test-1/votes/new'))
    assert.equal(await has(db, `skills/test-1/votes/${VOTER}`), false)
  }))

test('after a restore the leftover goes, not the real vote', () =>
  withDb(async (db) => {
    // A restore rewrites items and votes, so both votes look older than the
    // item. The stored vote date tells which came first.
    const cast = (day: number) => ({
      value: 'up',
      created_at: new Date(Date.UTC(2026, 11, day)),
    })
    await db.doc('skills/r/votes/a-real').set(cast(20))
    await db.doc('skills/r/votes/b-left').set(cast(1))
    await db.doc('skills/r').set(item({ thumbs_up: 1, thumbs_down: 0 }))
    assert.equal(await dropStaleVotes(db, 'skills', 'r'), 1)
    assert.ok(await has(db, 'skills/r/votes/a-real'))
    assert.equal(await has(db, 'skills/r/votes/b-left'), false)
  }))

test('old thumbs down, agent likes and legacy stars go too', () =>
  withDb(async (db) => {
    await republish(db, 'skills/disliked', 'down')
    await db.doc('agents/a/votes/x').set({ ...at, value: 'up' })
    await db.doc('agents/a/stars/y').set({})
    await db.doc('agents/a').set(item({ stars: 0 }))
    assert.equal(await dropStaleVotes(db, 'skills', 'disliked'), 1)
    assert.equal(await dropStaleVotes(db, 'agents', 'a'), 2)
  }))

test('the weekly cleanup counts first, then clears stuck items', () =>
  withDb(async (db) => {
    await republish(db, 'skills/test-1')
    const what = 'skills votes left from an earlier item'
    assert.equal((await purgeDeleted(db, { apply: false }))[what], 1)
    assert.ok(await has(db, `skills/test-1/votes/${VOTER}`))
    assert.equal((await purgeDeleted(db, { apply: true }))[what], 1)
    assert.equal(await has(db, `skills/test-1/votes/${VOTER}`), false)
  }))
