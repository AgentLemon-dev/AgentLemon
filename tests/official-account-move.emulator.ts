import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { Firestore } from 'firebase-admin/firestore'
import { createEmulatorCatalogExport } from './emulatorCatalogExport'
import {
  commitOps,
  exportedIds,
  loadSeeds,
  moveAll,
  planMove,
  planSize,
} from '../scripts/officialAccountMove'
import { planUndo, undo } from '../scripts/officialAccountUndo'
import { readOfficial } from '../scripts/officialAccount'
import { reportForeign } from '../scripts/officialAccountForeign'

const projectId = 'demo-agentlemon-official-move'
const OFFICIAL = 'official-uid'
const STRANGER = 'stranger-uid'

const EMAIL = 'official@example.invalid'
const authUser = (over: Record<string, unknown> = {}) => ({
  getUser: async () => ({
    email: EMAIL,
    emailVerified: true,
    disabled: false,
    ...over,
  }),
})
const auth = authUser()
const ok = { email: EMAIL, auth }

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
  await assert.rejects(moveAll(db, seeds, OFFICIAL, ok), /Refused/)
  assert.equal((await db.collection('skills').get()).size, 1)
  await db.doc('skills/weekly-plan').delete()

  // 4. Move. The public list is checked after every step and never changes.
  const baseline = await exportedIds()
  const stages: string[] = []
  await moveAll(db, seeds, OFFICIAL, {
    email: 'Official@Example.invalid',
    auth,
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

/** An empty database holding only the account's profile. */
async function fresh() {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080'
  process.env.AGENTLEMON_CATALOG_SOURCE = 'firestore'
  process.env.GOOGLE_CLOUD_PROJECT = projectId
  const db = new Firestore({ projectId })
  await clearAll(db)
  await db.doc(`users/${OFFICIAL}`).set({
    handle: 'agentlemonhq',
    display_name: 'AgentLemon',
    avatar_url: null,
    created_at: new Date(),
  })
  await db.doc('handles/agentlemonhq').set({ uid: OFFICIAL })
  await exportedIds() // provisions the seed agents, as the hourly export has
  return { db, seeds: await loadSeeds() }
}
const data = async (db: Firestore, path: string) =>
  (await db.doc(path).get()).data()

test('the move refuses an account it cannot check', async () => {
  const { db, seeds } = await fresh()
  const missing = {
    getUser: async () => {
      throw new Error('no such user')
    },
  }
  for (const options of [
    { auth },
    { email: EMAIL },
    { email: 'someone@else.invalid', auth },
    { email: EMAIL, auth: authUser({ emailVerified: false }) },
    { email: EMAIL, auth: authUser({ disabled: true }) },
    { email: EMAIL, auth: missing },
  ])
    await assert.rejects(moveAll(db, seeds, OFFICIAL, options), /Refused/)
  assert.equal((await db.collection('skills').get()).size, 0)
  assert.equal(await readOfficial(db), null)
})

test('the interim username stays held, and never blocks the undo', async () => {
  const { db, seeds } = await fresh()
  await moveAll(db, seeds, OFFICIAL, ok)
  assert.equal((await data(db, 'handles/agentlemonhq'))?.uid, OFFICIAL)
  await db.doc('handles/agentlemonhq').set({ uid: STRANGER })
  assert.deepEqual((await planUndo(db, seeds, OFFICIAL)).problems, [])
  await undo(db, seeds, OFFICIAL, { apply: true })
  assert.equal(await readOfficial(db), null)
  assert.equal((await data(db, `users/${OFFICIAL}`))?.handle, 'agentlemon')
  assert.equal((await data(db, 'handles/agentlemonhq'))?.uid, STRANGER)
  assert.equal((await data(db, 'skills/weekly-plan'))?.owner_uid, 'agentforge')
})

test('an undo stopped before the setting is emptied still shows everything', async () => {
  const { db, seeds } = await fresh()
  const before = await exportedIds()
  await moveAll(db, seeds, OFFICIAL, ok)
  const plan = await planUndo(db, seeds, OFFICIAL)
  for (const group of plan.handover) await commitOps(db, group)
  assert.equal((await readOfficial(db))?.uid, OFFICIAL)
  assert.deepEqual(await exportedIds(), before)
})

test('undo reports a hidden starter and a waiting edit, and leaves neither behind', async () => {
  const { db, seeds } = await fresh()
  const before = await exportedIds()
  await moveAll(db, seeds, OFFICIAL, ok)
  await db.doc('agents/valuation-analyst').update({ visibility: 'private' })
  await db
    .doc('skill_edits/weekly-plan')
    .set({ ...(await data(db, 'skills/weekly-plan')), version: '1.0.9' })
  const stop = await planUndo(db, seeds, OFFICIAL)
  assert.ok(stop.problems.some((p) => p.includes('agent valuation-analyst')))
  assert.ok(stop.problems.some((p) => p.includes('skill weekly-plan')))
  await undo(db, seeds, OFFICIAL, { apply: true, allowEdits: true })
  assert.equal((await db.doc('skill_edits/weekly-plan').get()).exists, false)
  assert.equal(
    (await data(db, 'agents/valuation-analyst'))?.visibility,
    'public',
  )
  assert.deepEqual(await exportedIds(), before)
})

test('a stopped move resumes after the source changed, and after an undo with edits', async () => {
  const { db, seeds } = await fresh()
  await assert.rejects(
    moveAll(db, seeds, OFFICIAL, {
      ...ok,
      check: async () => {
        throw new Error('stop')
      },
    }),
    /stop/,
  )
  const newer = {
    ...seeds,
    skills: seeds.skills.map((s, i) =>
      i ? s : { ...s, version: '1.9.0', tags: ['newer-source'] },
    ),
  }
  const id = newer.skills[0].id
  assert.deepEqual((await planMove(db, newer, OFFICIAL)).problems, [])
  await moveAll(db, newer, OFFICIAL, ok)
  assert.deepEqual((await data(db, `skills/${id}`))?.tags, ['newer-source'])
  assert.equal(
    (await data(db, `skill_versions/${id}@1.9.0`))?.owner_uid,
    OFFICIAL,
  )

  await db.doc(`skills/${id}`).update({ tags: ['edited-on-site'] })
  await db.doc('agents/valuation-analyst').update({ description: 'edited' })
  await undo(db, newer, OFFICIAL, { apply: true, allowEdits: true })
  assert.deepEqual((await planMove(db, newer, OFFICIAL)).problems, [])
  await moveAll(db, newer, OFFICIAL, ok)
  assert.deepEqual((await data(db, `skills/${id}`))?.tags, ['newer-source'])
  assert.notEqual(
    (await data(db, 'agents/valuation-analyst'))?.description,
    'edited',
  )
})

test('a rerun keeps a failed verdict, a deletion and a changed display name', async () => {
  const { db, seeds } = await fresh()
  await moveAll(db, seeds, OFFICIAL, ok)
  await db
    .doc('moderation_state/verification')
    .set({ verified: [], unverified: ['skill_weekly-plan'] }, { merge: true })
  const gone = `skills/${seeds.skills[1].id}`
  assert.equal((await db.doc(gone).get()).exists, true)
  await db.doc(gone).delete()
  await db
    .doc('agents/valuation-analyst')
    .update({ 'author.name': 'AgentLemon team' })
  const plan = await moveAll(db, seeds, OFFICIAL, ok)
  assert.equal(plan.counts['skills deleted since the move (left alone)'], 1)
  assert.equal((await db.doc(gone).get()).exists, false)
  const verdicts = await data(db, 'moderation_state/verification')
  assert.deepEqual(verdicts?.verified, [])
  assert.deepEqual(verdicts?.unverified, ['skill_weekly-plan'])
})

test('a moved starter stays Verified only for the text that was moved', async (t) => {
  const { db, seeds } = await fresh()
  const exporter = await createEmulatorCatalogExport(t, projectId)
  const verification = async () => {
    await exporter.run()
    return JSON.parse(
      await readFile(join(exporter.directory, 'verification.json'), 'utf8'),
    ) as { v: string[]; h: Record<string, string> }
  }
  const before = await verification()
  await moveAll(db, seeds, OFFICIAL, ok)
  assert.deepEqual(await verification(), before)
  assert.equal(Object.keys(before.h).length, 97)
  const next = {
    ...(await data(db, 'skills/weekly-plan')),
    version: '1.0.9',
    tags: ['nobody-checked-this'],
  }
  await db.doc('skills/weekly-plan').set(next)
  await db.doc('skill_versions/weekly-plan@1.0.9').set(next)
  assert.ok(!(await verification()).v.includes('skill_weekly-plan'))
})

test('the two commands run as commands, checking the real sign-in', async () => {
  const { db } = await fresh()
  const { getApps, initializeApp } = await import('firebase-admin/app')
  const { getAuth } = await import('firebase-admin/auth')
  const app = getApps()[0] ?? initializeApp({ projectId })
  await getAuth(app)
    .deleteUser(OFFICIAL)
    .catch(() => {})
  await getAuth(app).createUser({
    uid: OFFICIAL,
    email: EMAIL,
    emailVerified: true,
  })
  const run = (script: string, ...args: string[]) =>
    promisify(execFile)(
      process.execPath,
      // No --uid: the workflow finds the account by its username.
      ['--import', 'tsx', `scripts/${script}.ts`, ...args],
      { env: { ...process.env, OFFICIAL_ACCOUNT_EMAIL: EMAIL } },
    )
  await db.doc('handles/agentlemonhq').delete()
  await assert.rejects(
    run('officialAccountMove'),
    /No account has the username agentlemonhq/,
  )
  await db.doc('handles/agentlemonhq').set({ uid: OFFICIAL })
  assert.match((await run('officialAccountMove')).stdout, /Counts only/)
  assert.equal(await readOfficial(db), null)
  assert.match((await run('officialAccountMove', '--apply')).stdout, /Done/)
  assert.equal((await readOfficial(db))?.uid, OFFICIAL)
  assert.match(
    (await run('officialAccountUndo', '--apply', '--check-export')).stdout,
    /still runs/,
  )
  assert.equal(await readOfficial(db), null)
})

test('the counts say whose old versions block the move, and what points at them', async () => {
  const { db, seeds } = await fresh()
  const seed = seeds.skills[0]
  const old = `${seed.id}@${seed.version}`
  await db.doc('admins/maker').set({})
  await db.doc('users/maker').set({ handle: 'maker-handle' })
  await db.doc(`skill_versions/${old}`).set({
    ...seed,
    owner_uid: 'maker',
    description: 'an earlier save',
  })
  await db.doc('councils/mine').set({
    owner_uid: 'maker',
    members: [
      { ref: { kind: 'skill', id: seed.id, version: seed.version }, role: 'a' },
    ],
  })
  await db
    .doc('liked/reader')
    .set({ items: [`skill:${seed.id}`], visibility: 'private' })
  const plan = await planMove(db, seeds, OFFICIAL)
  const lines = await reportForeign(db, seeds, plan.foreign)
  assert.deepEqual(lines, [
    'account A: an admin, username maker-handle',
    `skill ${old}: account A, different text from the starter. Points at this version: councils 1 (1 of that account). Names the address (any version): Liked lists 1, councils 1.`,
  ])
  await assert.rejects(moveAll(db, seeds, OFFICIAL, ok), /Refused/)
  assert.equal(await readOfficial(db), null)
})
