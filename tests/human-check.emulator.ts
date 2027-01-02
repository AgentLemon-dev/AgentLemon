import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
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
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore'
import { humanCheck } from '../packages/connector/src/humanCheck'
import { createProfileStore } from '../src/services/profileStore'
import { castVote, submitReport } from '../src/services/ratings'
import { SEED_AGENTS } from '../src/data/seedAgents'
import { skill } from './skillFixture'

const key = 'practice-key'
const site = 'agentlemon.dev'
const profile = (uid: string) => ({
  handle: uid,
  display_name: 'Practice Member',
  avatar_url: null,
})
const expired = (uid: string) => {
  const expires = Date.now() - 1000
  const pass = createHash('sha256')
    .update(`${key}:${uid}:${expires}`)
    .digest('hex')
    .toUpperCase()
  return { pass, expires }
}

async function workerProof(uid: string) {
  const response = await humanCheck(
    new Request('https://worker.example.invalid/human-check', {
      method: 'POST',
      headers: {
        Origin: `https://${site}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ uid, token: 'practice-token' }),
    }),
    { BOT_CHECK_KEY: key, TURNSTILE_SECRET_KEY: 'practice-secret' },
    async () =>
      Response.json({ success: true, hostname: site, action: 'new-member' }),
  )
  assert.equal(response.status, 200)
  return (await response.json()) as { pass: string; expires: number }
}

for (const mode of ['off', 'watch', 'on'] as const) {
  test(`new profiles, item interactions and proof rules in ${mode} mode`, async (t) => {
    const env = await initializeTestEnvironment({
      projectId: 'demo-agentlemon',
      firestore: { rules: await readFile('firestore.rules', 'utf8') },
    })
    t.after(() => env.cleanup())
    await env.clearFirestore()
    const db = (uid: string) =>
      env
        .authenticatedContext(uid, {
          email_verified: true,
          email: `${uid}@example.invalid`,
        })
        .firestore()
    const item = 'field-guide'
    await env.withSecurityRulesDisabled(async (context) => {
      const server = context.firestore()
      if (mode !== 'off')
        await setDoc(doc(server, 'config/bot_check'), { key, mode })
      await setDoc(doc(server, 'config/bot_check_status'), { mode })
      await setDoc(doc(server, 'test_accounts/spruce-test@example.invalid'), {
        mode: 'always',
      })
      const visibility = 'public'
      const owner_uid = 'cedar-guide'
      const author = {
        uid: owner_uid,
        handle: owner_uid,
        name: 'Cedar Guide',
        verified: false,
      }
      const review_status = 'approved'
      await setDoc(doc(server, 'agents', item), {
        ...SEED_AGENTS[0],
        id: item,
        visibility,
        review_status,
        owner_uid,
        author,
        stats: { stars: 0, views: 0, updated_at: '2027-01-01' },
      })
      await setDoc(doc(server, 'skills', item), {
        ...skill({ id: item, name: 'Field Guide', visibility, author }),
        owner_uid,
        review_status,
      })
      await setDoc(doc(server, 'councils', item), {
        visibility,
        owner_uid,
        review_status,
      })
    })

    const create = (
      uid: string,
      proof?: Awaited<ReturnType<typeof workerProof>>,
    ) => createProfileStore(db(uid), uid).createProfile(profile(uid), proof)
    const gate = mode === 'on' ? assertFails : assertSucceeds
    await gate(create('fern-guide'))
    await assertFails(
      create('maple-guide', {
        pass: 'F'.repeat(64),
        expires: Date.now() + 5000,
      }),
    )
    await assertFails(create('birch-guide', await workerProof('pine-guide')))
    await assertFails(create('willow-guide', expired('willow-guide')))
    const pass = await workerProof('spruce-guide')
    if (mode === 'off') {
      await assertFails(create('spruce-guide', pass))
      await assertSucceeds(create('spruce-guide'))
    } else {
      await assertSucceeds(create('spruce-guide', pass))
    }
    const spruce = db('spruce-guide')
    const proof = doc(spruce, 'human_checks/spruce-guide')
    await assertSucceeds(getDoc(proof))
    await assertFails(getDoc(doc(db('fir-guide'), 'human_checks/spruce-guide')))
    await assertFails(getDocs(collection(spruce, 'human_checks')))
    await assertFails(updateDoc(proof, { expires: pass.expires + 1 }))
    await assertFails(deleteDoc(proof))
    // A direct write can't misrepresent a proof as a completed signup.
    await assertFails(
      setDoc(doc(db('ash-guide'), 'human_checks/ash-guide'), {
        ...(await workerProof('ash-guide')),
        passed_at: serverTimestamp(),
      }),
    )
    await assertFails(
      setDoc(doc(db('ash-guide'), 'config/bot_check'), { key, mode: 'off' }),
    )
    await assertFails(getDoc(doc(spruce, 'config/bot_check')))
    await assertSucceeds(getDoc(doc(spruce, 'config/bot_check_status')))

    for (const kind of ['agent', 'skill'] as const) {
      await gate(castVote(db('fir-guide'), kind, item, 'fir-guide', 'up'))
      await assertSucceeds(castVote(spruce, kind, item, 'spruce-guide', 'up'))
      await assertSucceeds(castVote(spruce, kind, item, 'spruce-guide', 'down'))
      await assertSucceeds(castVote(spruce, kind, item, 'spruce-guide', 'down'))
    }
    for (const kind of ['agent', 'skill', 'council'] as const) {
      await gate(
        submitReport(db('fir-guide'), kind, item, 'fir-guide', {
          reason: 'other',
        }),
      )
      await assertSucceeds(
        submitReport(spruce, kind, item, 'spruce-guide', { reason: 'other' }),
      )
    }
    const reset = 'spruce-test'
    const testDb = db(reset)
    await assertSucceeds(
      create(reset, mode === 'off' ? undefined : await workerProof(reset)),
    )
    await assertSucceeds(deleteDoc(doc(testDb, 'human_checks', reset)))
    await assertSucceeds(deleteDoc(doc(testDb, 'users', reset)))
    // The username claim is still held until the reset releases it as well.
    await assertSucceeds(deleteDoc(doc(testDb, 'handles', reset)))
    await assertSucceeds(
      create(reset, mode === 'off' ? undefined : await workerProof(reset)),
    )
  })
}
