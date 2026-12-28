import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { Firestore } from 'firebase-admin/firestore'
import { createEmulatorCatalogExport } from './emulatorCatalogExport'
import {
  exportedIds,
  loadSeeds,
  moveAll,
  planMove,
  planSize,
} from '../scripts/officialAccountMove'
import { planUndo, undo } from '../scripts/officialAccountUndo'
import { readOfficial } from '../scripts/officialAccount'

const projectId = 'demo-agentlemon-official-move'
const OFFICIAL = 'official-uid'
const STRANGER = 'stranger-uid'

async function clearAll(db: Firestore) {
  await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${projectId}/databases/(default)/documents`,
    { method: 'DELETE' },
  )
  void db
}

/** The exported files that name an owner, with every owner id swapped for one name. */
async function snapshot(dir: string, swap: string) {
  const read = async (name: string) =>
    (await readFile(join(dir, name), 'utf8')).replaceAll(swap, 'OWNER')
  return {
    catalog: JSON.parse(await read('catalog.json')) as { id: string }[],
    skills: JSON.parse(await read('skills.json')) as {
      skills: { id: string }[]
    },
    councils: JSON.parse(await read('councils.json')) as {
      councils: { id: string }[]
    },
    verification: JSON.parse(await read('verification.json')) as {
      v: string[]
    },
  }
}

test('the move, the filled export, and the undo leave the public catalog as it was', async (t) => {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080'
  process.env.AGENTLEMON_CATALOG_SOURCE = 'firestore'
  process.env.GOOGLE_CLOUD_PROJECT = projectId
  const db = new Firestore({ projectId })
  await clearAll(db)
  const seeds = await loadSeeds()
  const total =
    seeds.agents.length + seeds.skills.length + seeds.councils.length
  assert.equal(total, 97)
  const exporter = await createEmulatorCatalogExport(t, projectId)

  // A profile for the account (it uses agentlemonhq until the move).
  await db.doc(`users/${OFFICIAL}`).set({
    handle: 'agentlemonhq',
    display_name: 'AgentLemon',
    avatar_url: null,
    created_at: new Date(),
  })
  await db.doc('handles/agentlemonhq').set({ uid: OFFICIAL })

  // 1. Today: the source seeds are the starter items.
  await exporter.run()
  const before = await snapshot(exporter.directory, 'agentforge')
  assert.equal(before.catalog.length, seeds.agents.length)
  assert.equal(before.skills.skills.length, seeds.skills.length)
  assert.equal(before.councils.councils.length, seeds.councils.length)

  // 2. Counts only: nothing is written, and the counts are what we expect.
  const written = async () => (await db.collection('skills').get()).size
  const plan = await planMove(db, seeds, OFFICIAL)
  assert.deepEqual(plan.problems, [])
  assert.equal(plan.counts['agents to hand over'], 44)
  assert.equal(plan.counts['skills to store'], 42)
  assert.equal(plan.counts['councils to store'], 11)
  assert.equal(plan.counts['username to change'], 1)
  assert.equal(await written(), 0)

  // 3. A stranger holding a sample's address stops the move, writing nothing.
  await db.doc('skills/weekly-plan').set({
    id: 'weekly-plan',
    owner_uid: STRANGER,
    visibility: 'public',
    review_status: 'approved',
  })
  const blocked = await planMove(db, seeds, OFFICIAL)
  assert.ok(blocked.problems.some((p) => p.includes('skill weekly-plan')))
  await assert.rejects(moveAll(db, seeds, OFFICIAL), /Refused/)
  assert.equal((await db.collection('skills').get()).size, 1)
  await db.doc('skills/weekly-plan').delete()

  // 4. Move. The public list is checked after every step and never changes.
  const baseline = await exportedIds()
  const stages: string[] = []
  await moveAll(db, seeds, OFFICIAL, {
    email: 'Official@Example.invalid',
    async check(stage) {
      stages.push(stage)
      assert.deepEqual(await exportedIds(), baseline, stage)
    },
  })
  assert.deepEqual(stages, ['stored', 'filled', 'handed over'])
  // Rerunning finds nothing left to do.
  const again = await planMove(db, seeds, OFFICIAL)
  assert.deepEqual(again.problems, [])
  assert.equal(planSize(again), 0)
  assert.equal(
    (await db.doc(`users/${OFFICIAL}`).get()).get('handle'),
    'agentlemon',
  )
  assert.equal((await readOfficial(db))?.uid, OFFICIAL)
  assert.equal(
    (await db.doc('official_account/private').get()).get('email'),
    'official@example.invalid',
  )
  assert.equal(
    (await db.doc('agent_versions/valuation-analyst@1.0.0').get()).get(
      'owner_uid',
    ),
    OFFICIAL,
  )
  const verified = (await db.doc('moderation_state/verification').get()).get(
    'verified',
  ) as string[]
  assert.equal(verified.length, 97)

  // 5. Filled export: the same 97 items, same addresses, all Verified, owned
  // by the account and read from the database.
  await exporter.run()
  const filled = await snapshot(exporter.directory, OFFICIAL)
  assert.deepEqual(
    filled.catalog.map((a) => a.id),
    before.catalog.map((a) => a.id),
  )
  assert.deepEqual(
    filled.skills.skills.map((a) => a.id),
    before.skills.skills.map((a) => a.id),
  )
  assert.deepEqual(
    filled.councils.councils.map((a) => a.id),
    before.councils.councils.map((a) => a.id),
  )
  for (const key of [
    ...seeds.agents.map((a) => `agent_${a.id}`),
    ...seeds.skills.map((a) => `skill_${a.id}`),
    ...seeds.councils.map((a) => `council_${a.id}`),
  ])
    assert.ok(filled.verification.v.includes(key), key)
  const raw = JSON.parse(
    await readFile(join(exporter.directory, 'catalog.json'), 'utf8'),
  ) as { author: { uid: string; handle: string; name: string } }[]
  assert.ok(raw.every((a) => a.author.uid === OFFICIAL))
  assert.ok(raw.every((a) => a.author.handle === 'agentlemon'))

  // 7. A stranger's item on a sample's address never shows, in filled mode.
  await db.doc('skills/weekly-plan').update({ owner_uid: STRANGER })
  await exporter.run()
  const squat = await snapshot(exporter.directory, OFFICIAL)
  assert.ok(!squat.skills.skills.some((s) => s.id === 'weekly-plan'))
  await db.doc('skills/weekly-plan').update({ owner_uid: OFFICIAL })

  // 8. An edit made on the site (here: a new version written straight to the
  // database, live record and snapshot together) shows up.
  const live = (await db.doc('skills/weekly-plan').get()).data()!
  const next = { ...live, version: '1.0.9', tags: ['edited-on-site'] }
  await db.doc('skills/weekly-plan').set(next)
  await db.doc('skill_versions/weekly-plan@1.0.9').set(next)
  await exporter.run()
  const edited = JSON.parse(
    await readFile(join(exporter.directory, 'skills.json'), 'utf8'),
  ) as { skills: { id: string; tags: string[] }[] }
  assert.deepEqual(edited.skills.find((s) => s.id === 'weekly-plan')?.tags, [
    'edited-on-site',
  ])

  // 9. Undo: an edited item stops it unless allowed; then records go back first
  // and the setting is emptied last.
  const stop = await planUndo(db, seeds, OFFICIAL)
  assert.ok(stop.problems.some((p) => p.includes('skill weekly-plan')))
  await assert.rejects(undo(db, seeds, OFFICIAL, { apply: true }), /Refused/)
  assert.equal((await readOfficial(db))?.uid, OFFICIAL)
  await undo(db, seeds, OFFICIAL, { apply: true, allowEdits: true })
  assert.equal(await readOfficial(db), null)
  assert.equal(
    (await db.doc(`users/${OFFICIAL}`).get()).get('handle'),
    'agentlemonhq',
  )
  assert.equal(
    (await db.doc('agents/valuation-analyst').get()).get('owner_uid'),
    'agentforge',
  )

  // 10. The hourly export still runs and shows the same starter items.
  await exporter.run()
  const after = await snapshot(exporter.directory, 'agentforge')
  assert.deepEqual(after.catalog, before.catalog)
  assert.deepEqual(after.skills, before.skills)
  assert.deepEqual(after.councils, before.councils)
})
