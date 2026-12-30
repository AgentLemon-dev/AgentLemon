import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'
import { LIVE_LIMIT, liveUntil } from '../src/lib/liveMerge'

// The query the live lists run, built from the same limits.
test('live list query: far-future dates cannot crowd out real items, and a refresh sees the real list', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  await env.clearFirestore()
  const item = (id: string, at: string, status = 'approved') => ({
    id,
    visibility: 'public',
    review_status: status,
    owner_uid: 'o',
    stats: { updated_at: at },
  })
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore()
    for (let i = 0; i < LIVE_LIMIT; i++)
      await setDoc(
        doc(db, 'skills', `future-${i}`),
        item(`future-${i}`, `2099-01-0${(i % 9) + 1}T00:00:00Z`),
      )
    await setDoc(
      doc(db, 'skills', 'real-a'),
      item('real-a', '2026-12-28T11:00:00Z'),
    )
  })
  const db = env
    .authenticatedContext('reader', { email_verified: true })
    .firestore()
  const live = () =>
    getDocs(
      query(
        collection(db, 'skills'),
        where('visibility', '==', 'public'),
        where('review_status', '==', 'approved'),
        where('stats.updated_at', '>', '2026-12-28T10:00:00Z'),
        where(
          'stats.updated_at',
          '<=',
          liveUntil(Date.parse('2026-12-28T12:00:00Z')),
        ),
        orderBy('stats.updated_at', 'desc'),
        limit(LIVE_LIMIT),
      ),
    ).then((s) => s.docs.map((d) => d.id))
  assert.deepEqual(await assertSucceeds(live()), ['real-a'])
  // One item is rejected and another published: a refresh shows exactly that.
  await env.withSecurityRulesDisabled(async (c) => {
    const adminDb = c.firestore()
    await updateDoc(doc(adminDb, 'skills', 'real-a'), {
      review_status: 'rejected',
    })
    await setDoc(
      doc(adminDb, 'skills', 'real-b'),
      item('real-b', '2026-12-28T11:30:00Z'),
    )
  })
  assert.deepEqual(await live(), ['real-b'])
  await env.cleanup()
})
