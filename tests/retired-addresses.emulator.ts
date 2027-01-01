// Deleting an item retires its web address (README section 4, 2027-01-01).
// The second account tries to take it back, block it or undo the record.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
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
  setDoc,
  writeBatch,
} from 'firebase/firestore'
import { initializeApp, deleteApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { retiredPath } from '../src/lib/retiredAddress'
import { createProfileStore } from '../src/services/profileStore'
import { createSkillStore } from '../src/services/skillStore'
import { createAgentStore } from '../src/services/agentStore'
import { createCouncilStore } from '../src/services/councilStore'
import { retireGoneAddresses } from '../scripts/retireAddresses'
import { SEED_AGENTS } from '../src/data/seedAgents'
import type { CouncilInput } from '../src/lib/councilSchema'
import { skill } from './skillFixture'

const PROJECT = 'demo-agentlemon-retired'

test('a deleted address is never given out again', async () => {
  const env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  const app = initializeApp({ projectId: PROJECT }, 'retired')
  const server = getFirestore(app)
  const db = (uid: string) =>
    env.authenticatedContext(uid, { email_verified: true }).firestore()
  const alice = db('alice')
  const bob = db('bob')
  const mine = createSkillStore(alice, 'alice')
  const theirs = createSkillStore(bob, 'bob')
  const record = async (kind: 'agent' | 'skill' | 'council', id: string) =>
    server.doc(await retiredPath(kind, id)).get()
  const testOne = skill({ id: 'test-1', visibility: 'private' })

  try {
    await env.clearFirestore()
    for (const uid of ['alice', 'bob'])
      await createProfileStore(db(uid), uid).createProfile({
        handle: uid,
        display_name: uid,
        avatar_url: null,
      })

    // The hash the site computes is the one the rules compute.
    await assertSucceeds(mine.createSkill(testOne))
    await assertSucceeds(mine.deleteSkill('test-1'))
    const used = await record('skill', 'test-1')
    assert.ok(used.exists)
    assert.deepEqual(used.data(), {})

    // Neither the same person nor anyone else gets it back, through the
    // store or around it.
    await assert.rejects(mine.createSkill(testOne), /Skill id is taken/)
    await assert.rejects(theirs.createSkill(testOne), /Skill id is taken/)
    await assertSucceeds(mine.createSkill(skill({ id: 'test-1-alice' })))
    const stored = (await server.doc('skills/test-1-alice').get()).data()!
    await assertFails(
      setDoc(doc(alice, 'skills/test-1'), {
        ...stored,
        id: 'test-1',
        visibility: 'private',
        review_status: 'pending',
      }),
    )
    // The same name is still free for a different kind of item.
    const agents = createAgentStore(alice, 'alice')
    const manifest = { ...SEED_AGENTS[0]!, id: 'test-1' }
    await assertSucceeds(
      agents.createAgent({ ...manifest, visibility: 'private' }),
    )

    // A record cannot be listed, changed or removed.
    const path = await retiredPath('skill', 'test-1')
    await assertSucceeds(getDoc(doc(bob, path)))
    await assertFails(deleteDoc(doc(alice, path)))
    await assertFails(setDoc(doc(alice, path), { a: 1 }))
    await assertFails(
      getDocs(query(collection(alice, 'retired_addresses'), limit(1))),
    )

    // Nobody can block a name they never held: not with no note, not with a
    // note about a missing item, about another person's item, or about an
    // item that stays.
    const block = async (kind: 'skill', id: string, withDelete = false) => {
      const batch = writeBatch(bob)
      batch.set(doc(bob, 'users/bob/private/address_retiring'), { kind, id })
      batch.set(doc(bob, await retiredPath(kind, id)), {})
      if (withDelete) batch.delete(doc(bob, `${kind}s/${id}`))
      return batch.commit()
    }
    await assertFails(
      setDoc(doc(bob, await retiredPath('skill', 'wanted')), {}),
    )
    await assertFails(block('skill', 'wanted'))
    await assertFails(block('skill', 'test-1-alice'))
    await assertFails(block('skill', 'test-1-alice', true))
    await assertSucceeds(theirs.createSkill(skill({ id: 'bobs' })))
    await assertFails(block('skill', 'bobs'))
    // A record for a different name than the note says.
    const swap = writeBatch(bob)
    swap.set(doc(bob, 'users/bob/private/address_retiring'), {
      kind: 'skill',
      id: 'bobs',
    })
    swap.set(doc(bob, await retiredPath('skill', 'wanted')), {})
    swap.delete(doc(bob, 'skills/bobs'))
    await assertFails(swap.commit())

    // A delete that leaves no record is refused (a tab opened before this).
    await assertFails(deleteDoc(doc(bob, 'skills/bobs')))

    // Agents and councils behave the same.
    await assertSucceeds(agents.deleteAgent('test-1'))
    await assert.rejects(
      agents.createAgent({ ...manifest, visibility: 'private' }),
      /Agent id is taken/,
    )
    await assertFails(deleteDoc(doc(bob, 'agents/test-1')))
    await assertSucceeds(mine.createSkill(skill({ id: 'second' })))
    const councils = createCouncilStore(alice, 'alice')
    const team: CouncilInput = {
      council_schema_version: 1,
      id: 'team',
      version: '1.0.0',
      name: 'Team',
      description: 'Two members.',
      tags: ['test'],
      instructions: 'Work together.',
      members: ['test-1-alice', 'second'].map((id, i) => ({
        ref: { kind: 'skill', id, version: skill().version },
        role: `Role ${i}`,
        order: i + 1,
      })),
    }
    await assertSucceeds(councils.create(team))
    await assertSucceeds(councils.delete('team'))
    assert.ok((await record('council', 'team')).exists)
    await assert.rejects(councils.create(team), /council ID is taken/)

    // Items deleted before this change are found by what they left behind.
    await server.doc('skill_versions/old-public@1.0.0').set({})
    await server.doc('export_sources/agents/changes/old-agent').set({})
    await server.doc('pulled_items/current').set({ keys: ['skill:old-bad'] })
    await server.doc('skills/ghost/comments/one').set({})
    await server.doc('skill_versions/second@1.0.0').set({})
    assert.equal(await retireGoneAddresses(server, { apply: false }), 4)
    assert.equal((await record('skill', 'old-public')).exists, false)
    assert.equal(await retireGoneAddresses(server, { apply: true }), 4)
    for (const [kind, id] of [
      ['skill', 'old-public'],
      ['agent', 'old-agent'],
      ['skill', 'old-bad'],
      ['skill', 'ghost'],
    ] as const)
      assert.ok((await record(kind, id)).exists, id)
    // An item that exists keeps its address.
    assert.equal((await record('skill', 'second')).exists, false)
    assert.equal(await retireGoneAddresses(server, { apply: true }), 0)
  } finally {
    await deleteApp(app)
    await env.cleanup()
  }
})
