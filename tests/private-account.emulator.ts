import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing'
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  type Firestore,
} from 'firebase/firestore'
import { SEED_AGENTS } from '../src/data/seedAgents'
import type { AgentRecord } from '../src/types/agent'
import { createAgentStore } from '../src/services/agentStore'
import { createProfileStore } from '../src/services/profileStore'

test('a private account cannot make anything public', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    const as = (uid: string) =>
      env
        .authenticatedContext(uid, { email_verified: true })
        .firestore() as unknown as Firestore
    for (const uid of ['alice', 'bob', 'carol'])
      await createProfileStore(as(uid), uid).createProfile({
        handle: uid + '-user',
        display_name: uid,
        avatar_url: null,
      })
    const agents = createAgentStore(as('alice'), 'alice')
    const manifest = (id: string, visibility: AgentRecord['visibility']) => ({
      ...structuredClone(SEED_AGENTS[0]),
      id,
      visibility,
    })
    const privacy = (on: boolean) =>
      setDoc(doc(as('alice'), 'account_privacy', 'alice'), { private: on })
    const saves = (visibility: string) =>
      setDoc(doc(as('alice'), 'profile_saves', 'alice'), {
        items: [],
        visibility,
        updated_at: serverTimestamp(),
      })
    const read = (uid: string, path: string) => getDoc(doc(as(uid), path))

    // While public: publish one agent, share bookmarks and a stack.
    await agents.createAgent(manifest('alice-old', 'public'))
    await saves('public')
    await setDoc(doc(as('alice'), 'profile_stacks', 'alice'), {
      stacks: [],
      updated_at: serverTimestamp(),
    })
    await assertSucceeds(read('carol', 'profile_saves/alice'))

    await privacy(true)
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore()
      // bob is a friend (both follow); carol is only an approved follower.
      for (const [target, follower] of [
        ['alice', 'bob'],
        ['bob', 'alice'],
        ['alice', 'carol'],
      ])
        await setDoc(doc(db, 'users', target, 'followers', follower), {
          follower_uid: follower,
          target_uid: target,
          status: 'active',
        })
    })

    // An older Public bookmarks tab reaches friends only; shared stacks reach
    // every approved follower.
    for (const uid of ['alice', 'bob'])
      await assertSucceeds(read(uid, 'profile_saves/alice'))
    await assertFails(read('carol', 'profile_saves/alice'))
    for (const uid of ['alice', 'bob', 'carol'])
      await assertSucceeds(read(uid, 'profile_stacks/alice'))
    // The old list can still be saved; it cannot be made Public again after.
    await assertSucceeds(saves('public'))
    await assertSucceeds(saves('friends'))
    await assertFails(saves('public'))

    await assert.rejects(agents.createAgent(manifest('alice-new', 'public')))
    await assert.doesNotReject(
      agents.createAgent(manifest('alice-mine', 'private')),
    )
    await assert.rejects(agents.setAgentVisibility('alice-mine', 'public'))
    await assert.doesNotReject(
      agents.setAgentVisibility('alice-mine', 'friends'),
    )
    // The one that was already public can be moved down, not edited as public.
    await assert.rejects(
      agents.updateAgent({ ...manifest('alice-old', 'public'), name: 'New' }),
    )
    await assert.doesNotReject(
      agents.setAgentVisibility('alice-old', 'friends'),
    )

    // Public again: nothing moved back, and publishing works.
    await privacy(false)
    assert.equal(
      (await agents.getAgentRecord('alice-old'))?.visibility,
      'friends',
    )
    await assert.doesNotReject(
      agents.setAgentVisibility('alice-mine', 'public'),
    )
  } finally {
    await env.cleanup()
  }
})
