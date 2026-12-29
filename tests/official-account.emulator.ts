import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { syncFreezes } from '../scripts/freezeSync'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore'
import { Firestore } from 'firebase-admin/firestore'
import { createAgentStore } from '../src/services/agentStore'
import { createCouncilStore } from '../src/services/councilStore'
import { createProfileStore } from '../src/services/profileStore'
import { createSkillStore } from '../src/services/skillStore'
import {
  RESERVED_AGENT_IDS,
  RESERVED_COUNCIL_IDS,
  RESERVED_SKILL_IDS,
} from '../src/lib/reservedIds'
import { SEED_AGENTS } from '../src/data/seedAgents'
import { skill } from './skillFixture'

// Only the official account may use a sample's address or the username
// "agentlemon", and it is never deletable or listed as a test account. With no
// setting, nobody is exempt and everything is as it was.
const OFFICIAL_EMAIL = 'official-account@example.invalid'

test('the official account setting gates sample addresses, the username, deletion and test accounts', async () => {
  const projectId = 'demo-agentlemon-official'
  const env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  const db = new Firestore({ projectId })
  const as = (uid: string, email = `${uid}@example.com`) =>
    env.authenticatedContext(uid, { email, email_verified: true }).firestore()
  const official = as('official', OFFICIAL_EMAIL)
  const person = as('person')
  const admin = as('admin')
  try {
    await env.clearFirestore()
    await db.doc('admins/admin').set({})
    // The official account is NOT an admin here: the protections must hold by id.
    for (const [uid, handle] of [
      ['official', 'agentlemonhq'],
      ['person', 'person-handle'],
      ['admin', 'admin-handle'],
    ])
      await db.doc(`users/${uid}`).set({
        handle,
        display_name: uid === 'official' ? 'AgentLemon' : uid,
        avatar_url: null,
        created_at: new Date(),
      })

    const skillId = RESERVED_SKILL_IDS[0]
    const agentId = RESERVED_AGENT_IDS[0]
    const councilId = RESERVED_COUNCIL_IDS[0]
    const makeSkill = (db: typeof person, uid: string, id: string) =>
      createSkillStore(db, uid).createSkill(
        skill({
          id,
          visibility: 'private',
          author: { uid, name: uid, handle: 'x', verified: false },
        }),
      )
    const makeAgent = (db: typeof person, uid: string, id: string) =>
      createAgentStore(db, uid).createAgent({
        ...SEED_AGENTS[0],
        id,
        visibility: 'private',
      })

    // --- No setting: nobody, official or not, may use a sample address.
    await assertFails(makeSkill(person, 'person', skillId))
    await assertFails(makeSkill(official, 'official', skillId))
    await assertFails(makeAgent(person, 'person', agentId))
    await assertSucceeds(makeSkill(person, 'person', 'my-own-skill'))
    await assertSucceeds(makeAgent(person, 'person', 'my-own-agent'))
    // The username is reserved for everyone.
    await assertFails(
      setDoc(doc(official, 'handles/agentlemon'), { uid: 'official' }),
    )
    // The setting itself cannot be written or listed from the site.
    await assertFails(
      setDoc(doc(admin, 'official_account/current'), { uid: 'person' }),
    )

    // --- Setting filled (written with Admin access, as the script does).
    await db.doc('official_account/current').set({ uid: 'official' })
    await db.doc('official_account/private').set({ email: OFFICIAL_EMAIL })
    await assertSucceeds(getDoc(doc(person, 'official_account/current')))
    await assertFails(getDoc(doc(person, 'official_account/private')))
    await assertFails(getDoc(doc(admin, 'official_account/private')))

    await assertSucceeds(makeSkill(official, 'official', skillId))
    await assertSucceeds(makeAgent(official, 'official', agentId))
    await assertFails(makeSkill(person, 'person', RESERVED_SKILL_IDS[1]))
    await assertFails(makeAgent(person, 'person', RESERVED_AGENT_IDS[1]))
    // A sample address of another kind is not a free pass: ids are per kind.
    await assertSucceeds(makeSkill(person, 'person', RESERVED_AGENT_IDS[2]))

    // Council, through the same store the site uses.
    const members = [agentId, RESERVED_AGENT_IDS[1]].map((id) => ({
      ref: { kind: 'agent' as const, id, version: '1.0.0' },
      role: 'Check one part of the report',
      order: 1,
    }))
    const council = (id: string) => ({
      council_schema_version: 1 as const,
      id,
      version: '1.0.0',
      visibility: 'private' as const,
      name: 'A council',
      description: 'Assemble a report from independent checks.',
      tags: ['writing'],
      origin_app: 'chatgpt',
      instructions:
        'Check the available inputs. Compare findings and write the report.',
      members,
    })
    await assertFails(
      createCouncilStore(person, 'person').create(council(councilId)),
    )
    await assertSucceeds(
      createCouncilStore(official, 'official').create(council(councilId)),
    )

    // The username "agentlemon": the official account only. Taking it is
    // the real handle change: the profile and the handle move together.
    const take = async (db: typeof person, uid: string) => {
      const profile = await getDoc(doc(db, `users/${uid}`))
      const batch = writeBatch(db)
      batch.set(doc(db, 'handles/agentlemon'), { uid })
      batch.set(doc(db, `users/${uid}`), {
        handle: 'agentlemon',
        display_name: profile.get('display_name'),
        avatar_url: null,
        created_at: profile.get('created_at'),
      })
      return batch.commit()
    }
    await assertFails(take(person, 'person'))
    await assertSucceeds(take(official, 'official'))
    // It can still change its name and picture, though the username is
    // reserved, and it cannot let go of the old one.
    await db.doc('handles/agentlemonhq').set({ uid: 'official' })
    await assertSucceeds(
      createProfileStore(official, 'official').updateProfile({
        display_name: 'Agent Lemon',
        avatar_url: 'https://example.com/lemon.png',
      }),
    )
    await assertFails(deleteDoc(doc(official, 'handles/agentlemonhq')))
    await assertFails(
      setDoc(doc(person, 'handles/agentlemonhq'), { uid: 'person' }),
    )

    // Never deletable: the request is refused for the official account,
    // while an ordinary account can ask.
    const ask = (db: typeof person, uid: string) =>
      setDoc(doc(db, `account_deletions/${uid}`), {
        requested_at: serverTimestamp(),
      })
    const fresh = (uid: string, email = `${uid}@example.com`) =>
      env
        .authenticatedContext(uid, {
          email,
          email_verified: true,
          auth_time: Math.floor(Date.now() / 1000),
        } as never)
        .firestore()
    await assertFails(ask(fresh('official', OFFICIAL_EMAIL), 'official'))
    await assertSucceeds(ask(fresh('person'), 'person'))

    // Never frozen: an admin cannot list it, and the job that disables
    // sign-ins skips an entry written some other way.
    const freeze = (uid: string) =>
      setDoc(doc(admin, `frozen_accounts/${uid}`), {
        frozen_at: serverTimestamp(),
        frozen_by: 'admin',
        note: '',
      })
    await assertFails(freeze('official'))
    await assertSucceeds(freeze('person'))
    await db.doc('frozen_accounts/person').delete()
    await db.doc('frozen_accounts/official').set({ frozen_at: new Date() })
    const synced = await syncFreezes(db, {
      getUser: async () => assert.fail('the official sign-in was touched'),
      listUsers: async () => ({ users: [] }),
    } as never)
    assert.deepEqual(synced, { disabled: 0, enabled: 0, problems: [] })
    await db.doc('frozen_accounts/official').delete()

    // Never a test account: listing its email is refused, an admin cannot
    // add it, and even a listed entry cannot wipe its profile.
    const listed = { mode: 'always', updated_at: serverTimestamp() }
    await assertFails(
      setDoc(doc(admin, `test_accounts/${OFFICIAL_EMAIL}`), listed),
    )
    await assertSucceeds(
      setDoc(doc(admin, 'test_accounts/someone@example.com'), listed),
    )
    await db
      .doc(`test_accounts/${OFFICIAL_EMAIL}`)
      .set({ mode: 'always', updated_at: new Date() })
    await assertFails(deleteDoc(doc(official, 'users/official')))
    await db
      .doc('test_accounts/person@example.com')
      .set({ mode: 'always', updated_at: new Date() })
    await assertSucceeds(deleteDoc(doc(person, 'users/person')))

    // --- Setting emptied: back to today. The id protects nothing any more,
    // and sample addresses are closed to everyone again.
    await db.doc('official_account/current').set({ uid: '' })
    await assertFails(makeSkill(official, 'official', RESERVED_SKILL_IDS[3]))
    await assertSucceeds(ask(fresh('official', OFFICIAL_EMAIL), 'official'))
  } finally {
    await env.cleanup()
  }
})
