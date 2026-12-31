// A harmful takedown can be undone, but only for the unchanged text that was
// removed, and never by its own author (firestore.rules restoresRemoved).
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import { deleteApp, initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import { seedRecord } from '../scripts/export-catalog'
import { listToVerify, removedUnchanged } from '../scripts/reviewQueue'
import { SEED_AGENTS } from '../src/data/seedAgents'
import { removedState } from '../src/lib/removedItems'
import { createAgentStore } from '../src/services/agentStore'
import { createCouncilStore } from '../src/services/councilStore'
import { createProfileStore } from '../src/services/profileStore'
import { approveUnchanged } from '../src/services/removedItems'
import { createSkillStore } from '../src/services/skillStore'
import { skill } from './skillFixture'

const PROJECT = 'demo-agentlemon-removed'
const at = () => new Date().toISOString()

test('restore puts back only the unchanged removed text', async (t) => {
  const env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  const app = initializeApp({ projectId: PROJECT }, 'removed')
  const server = getFirestore(app)
  const db = (uid: string) =>
    env.authenticatedContext(uid, { email_verified: true }).firestore()
  const ownerDb = db('alice')
  const adminDb = db('reviewer')
  const agents = createAgentStore(ownerDb, 'alice')
  const skills = createSkillStore(ownerDb, 'alice')
  const reviewAgents = createAgentStore(adminDb, 'reviewer')
  const reviewSkills = createSkillStore(adminDb, 'reviewer')

  const list = (keys: string[]) =>
    assertSucceeds(
      setDoc(doc(adminDb, 'pulled_items/current'), {
        keys,
        updated_at: at(),
      }),
    )
  /** What the site does on a harmful take-down. */
  async function note(kind: 'agent' | 'skill', id: string) {
    const version = (await server.doc(`${kind}s/${id}`).get()).get('version')
    await assertSucceeds(
      setDoc(doc(adminDb, 'removed_items', `${kind}_${id}`), {
        kind,
        item_id: id,
        owner_uid: 'alice',
        version,
        removed_at: at(),
      }),
    )
  }
  const candidate = async (kind: 'agent' | 'skill', id: string) => ({
    kind,
    id,
    edit: false,
    record: (await server.doc(`${kind}s/${id}`).get()).data() as never,
    waitingSince: '',
  })
  async function state(kind: 'agent' | 'skill', id: string) {
    const item = (await server.doc(`${kind}s/${id}`).get()).data()!
    const noted = (await server.doc(`removed_items/${kind}_${id}`).get()).get(
      'version',
    )
    const snapshot = (
      await server.doc(`${kind}_versions/${id}@${noted ?? item.version}`).get()
    ).data()
    return removedState({
      item,
      snapshot: snapshot ?? null,
      noted: noted ?? null,
      reviewer: 'reviewer',
    })
  }

  try {
    await env.clearFirestore()
    for (const uid of ['alice', 'reviewer'])
      await createProfileStore(db(uid), uid).createProfile({
        handle: `${uid}-user`,
        display_name: uid,
        avatar_url: null,
      })
    await server.doc('admins/reviewer').set({})

    const agentId = 'removed-agent'
    await agents.createAgent({
      ...SEED_AGENTS[0],
      id: agentId,
      version: '1.0.0',
      visibility: 'public',
    })
    await reviewAgents.reviewAgent(agentId, 'approved')
    const skillId = 'removed-skill'
    await skills.createSkill(skill({ id: skillId }))
    await reviewSkills.reviewSkill(skillId, 'approved')
    // Votes since approval: the item no longer equals its snapshot exactly.
    await server.doc(`agents/${agentId}`).update({ 'stats.stars': 3 })
    await server.doc(`skills/${skillId}`).update({ 'stats.thumbs_up': 2 })

    for (const [kind, id, review] of [
      ['agent', agentId, reviewAgents.reviewAgent],
      ['skill', skillId, reviewSkills.reviewSkill],
    ] as const) {
      await t.test(
        `${kind}: removed, hidden and shown again, restored`,
        async () => {
          await review(id, 'rejected')
          await list([`${kind}:${id}`])
          await note(kind, id)
          assert.equal(await state(kind, id), 'restore')
          await assertSucceeds(
            getDoc(doc(adminDb, `${kind}_versions/${id}@1.0.0`)),
          )
          await assertFails(
            getDoc(doc(ownerDb, `${kind}_versions/${id}@1.0.0`)),
          )
          await assertFails(getDoc(doc(ownerDb, `removed_items/${kind}_${id}`)))

          // The author switches it to Only me and back: still held, not live.
          const store = kind === 'agent' ? agents : skills
          const set =
            kind === 'agent'
              ? agents.setAgentVisibility
              : skills.setSkillVisibility
          assert.ok(store)
          await set(id, 'private')
          await set(id, 'public')
          assert.equal(
            await removedUnchanged(server, await candidate(kind, id)),
            true,
          )

          // The Removed tab asks for one request at a time, there or not.
          const asked = doc(adminDb, 'review_requests', `${kind}_${id}`)
          await assertSucceeds(getDoc(asked))

          // The author's request survives the job while the item is down.
          await assertSucceeds(
            setDoc(doc(ownerDb, 'review_requests', `${kind}_${id}`), {
              kind,
              item_id: id,
              owner_uid: 'alice',
              requested_at: at(),
            }),
          )
          await listToVerify(server)
          assert.ok(
            (await server.doc(`review_requests/${kind}_${id}`).get()).exists,
          )

          // The owner cannot restore it, even as an admin.
          await server.doc('admins/alice').set({})
          await assertFails(approveUnchanged(ownerDb as never, kind, id))
          await server.doc('admins/alice').delete()
          // Nor can anyone once it is off the removed list.
          await list([])
          await assertFails(approveUnchanged(adminDb as never, kind, id))
          await list([`${kind}:${id}`])

          // Sent back as an edit of a since changed live item, under a new
          // version number: still the removed text.
          const sent = await candidate(kind, id)
          const record = { ...(sent.record as object), version: '9.0.0' }
          assert.equal(
            await removedUnchanged(server, {
              ...sent,
              edit: true,
              record: record as never,
            }),
            true,
          )

          await assertSucceeds(approveUnchanged(adminDb as never, kind, id))
          const back = (await server.doc(`${kind}s/${id}`).get()).data()!
          assert.equal(back.review_status, 'approved')
          assert.equal(
            kind === 'agent' ? back.stats.stars : back.stats.thumbs_up,
            kind === 'agent' ? 3 : 2,
          )
        },
      )

      await t.test(`${kind}: a changed item cannot be restored`, async () => {
        await review(id, 'rejected')
        await server.doc(`${kind}s/${id}`).update({
          description: 'Edited after the takedown, same version.',
        })
        assert.equal(await state(kind, id), 'changed')
        assert.equal(
          await removedUnchanged(server, await candidate(kind, id)),
          false,
        )
        await assertFails(approveUnchanged(adminDb as never, kind, id))
        // A new version is not the removed one either, noted or not.
        await server.doc(`${kind}s/${id}`).update({ version: '1.0.1' })
        await assertFails(approveUnchanged(adminDb as never, kind, id))
        await server.doc(`removed_items/${kind}_${id}`).delete()
        await assertFails(approveUnchanged(adminDb as never, kind, id))
      })
    }

    await t.test('an older takedown with no note can be restored', async () => {
      const id = 'older-skill'
      await skills.createSkill(skill({ id }))
      await reviewSkills.reviewSkill(id, 'approved')
      await server.doc(`skills/${id}`).update({ 'stats.thumbs_up': 1 })
      await reviewSkills.reviewSkill(id, 'rejected')
      await list([`skill:${id}`])
      assert.equal(await state('skill', id), 'restore')
      await assertSucceeds(approveUnchanged(adminDb as never, 'skill', id))
    })

    await t.test('the largest skill still restores', async () => {
      const id = 'largest-skill'
      const base = skill({ id })
      await skills.createSkill(
        skill({
          id,
          files: [
            ...base.files,
            ...Array.from({ length: 18 }, (_, n) => ({
              path: `references/f${n}.md`,
              kind: 'reference' as const,
              content: 'x\n',
            })),
          ],
          tags: Array.from({ length: 10 }, (_, n) => `tag-${n}`),
        }),
      )
      await reviewSkills.reviewSkill(id, 'approved')
      await server.doc(`skills/${id}`).update({ 'stats.thumbs_up': 1 })
      await reviewSkills.reviewSkill(id, 'rejected')
      await list([`skill:${id}`])
      await note('skill', id)
      await assertSucceeds(approveUnchanged(adminDb as never, 'skill', id))
    })

    await t.test('a council goes back through its own review', async () => {
      const seeded = SEED_AGENTS.slice(0, 2).map((seed) => seedRecord(seed))
      for (const seed of seeded) {
        await server.doc(`agents/${seed.id}`).set(seed)
        await server.doc(`agent_versions/${seed.id}@${seed.version}`).set(seed)
      }
      const councils = createCouncilStore(ownerDb, 'alice')
      const reviewCouncils = createCouncilStore(adminDb, 'reviewer')
      await councils.create({
        council_schema_version: 1,
        id: 'removed-council',
        version: '1.0.0',
        visibility: 'public',
        name: 'Pair council',
        description: 'Two checks.',
        tags: ['writing'],
        instructions: 'Check.',
        members: seeded.map(({ id, version }, index) => ({
          ref: { kind: 'agent' as const, id, version },
          role: 'Check',
          order: index + 1,
        })),
      })
      await councils.setVisibility('removed-council', 'public')
      await reviewCouncils.review('removed-council', 'approved', false)
      await reviewCouncils.review('removed-council', 'rejected', false)
      await assertSucceeds(
        getDoc(doc(adminDb, 'council_versions/removed-council@1.0.0')),
      )
      await reviewCouncils.review('removed-council', 'approved', false)
    })
  } finally {
    await deleteApp(app)
    await env.cleanup()
  }
})
