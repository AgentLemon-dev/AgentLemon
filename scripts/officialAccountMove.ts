// Moves the 97 starter items (44 agents, 42 skills, 11 councils) from the seed
// owner to the official AgentLemon account, so they can be edited on the site.
// See docs/OFFICIAL_ACCOUNT.md. Nothing here runs on its own.
//
//   tsx scripts/officialAccountMove.ts --uid <uid>           counts only
//   tsx scripts/officialAccountMove.ts --uid <uid> --apply   move, in three steps
//
// Counts only is the default. It stops (exit 1, nothing written) when anything
// is off. Every step can be run again: it finds what is already done. Admin
// access is needed (the same credentials as the export). The account's email
// is read from OFFICIAL_ACCOUNT_EMAIL and goes into the database only.
//
// The three steps keep the public catalog the same at every point, because the
// hourly export can run between any two writes:
//   1. Store the starter items that live only in the source (skills, councils)
//      and the Verified list, still owned by the seed owner. Nothing changes
//      on the site: the source still wins while the setting is empty.
//   2. Fill the setting. The export now reads the starter items from the
//      database. They are still the seed owner's, which it accepts.
//   3. Hand each item to the account, one item and its versions per atomic
//      write, then move the username agentlemonhq -> agentlemon.
// After each step the script runs the export into a temp folder and stops if
// the list of public items is not the same 97 plus everything else.
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { SEED_AGENTS } from '../src/data/seedAgents'
import { validateAgentRecord } from '../src/lib/validateManifest'
import { seedRecord } from './export-catalog'
import { loadSeedCouncils, loadSeedSkills } from './seedItems'
import {
  INTERIM_HANDLE,
  OFFICIAL_HANDLE,
  PRIVATE_PATH,
  SEED_OWNER,
  SETTING_PATH,
  officialAuthor,
} from './officialAccount'
import type { AgentManifest, AgentRecord } from '../src/types/agent'
import type { SkillManifest } from '../src/types/skill'
import type { CouncilManifest } from '../src/types/council'

export type Kind = 'agent' | 'skill' | 'council'
export const COLLECTIONS: Record<Kind, { live: string; versions: string }> = {
  agent: { live: 'agents', versions: 'agent_versions' },
  skill: { live: 'skills', versions: 'skill_versions' },
  council: { live: 'councils', versions: 'council_versions' },
}

export interface Seeds {
  agents: readonly AgentManifest[]
  skills: readonly SkillManifest[]
  councils: readonly CouncilManifest[]
}
export async function loadSeeds(): Promise<Seeds> {
  const [skills, councils] = await Promise.all([
    loadSeedSkills(),
    loadSeedCouncils(),
  ])
  return { agents: SEED_AGENTS, skills, councils }
}

export type Op =
  | { type: 'set'; path: string; data: Record<string, unknown>; mark?: string }
  | {
      type: 'update'
      path: string
      data: Record<string, unknown>
      mark?: string
    }
  | { type: 'delete'; path: string }

export interface Plan {
  /** Step 1: records to store, still owned by the seed owner. */
  prepare: Op[]
  /** Step 3: one group per item (record plus its versions), written atomically. */
  handover: Op[][]
  /** Step 3: the account's username. */
  profile: Op[]
  counts: Record<string, number>
  problems: string[]
  /** Items whose stored content differs from the source (edited on the site). */
  edited: string[]
  /** Keys (agent_<id>, skill_<id>, council_<id>) for the Verified list. */
  keys: string[]
}

const emptyPlan = (): Plan => ({
  prepare: [],
  handover: [],
  profile: [],
  counts: {},
  problems: [],
  edited: [],
  keys: [],
})
export const planSize = (plan: Plan) =>
  plan.prepare.length +
  plan.handover.reduce((n, group) => n + group.length, 0) +
  plan.profile.length
const bump = (plan: Plan, name: string, by = 1) => {
  plan.counts[name] = (plan.counts[name] ?? 0) + by
}
const markOf = (kind: Kind, live: boolean, id: string) =>
  `export_sources/${live ? COLLECTIONS[kind].live : COLLECTIONS[kind].versions}/changes/${id}`

/** What a stored record holds apart from who owns it. */
function content(data: Record<string, unknown> | undefined) {
  if (!data) return undefined
  const { owner_uid: _owner, author: _author, ...rest } = data
  void _owner
  void _author
  return rest
}

interface Item {
  kind: Kind
  id: string
  version: string
  /** The record as the database would hold it for this owner. */
  record(
    owner: string,
    author: ReturnType<typeof officialAuthor>,
  ): Record<string, unknown>
  seedAuthor: Record<string, unknown>
}

function items(seeds: Seeds): Item[] {
  return [
    ...seeds.agents.map((seed): Item => ({
      kind: 'agent',
      id: seed.id,
      version: seed.version,
      record: (owner, author) => ({
        ...seedRecord(seed),
        owner_uid: owner,
        author,
      }),
      seedAuthor: { ...seed.author },
    })),
    ...seeds.skills.map((seed): Item => ({
      kind: 'skill',
      id: seed.id,
      version: seed.version,
      record: (owner, author) => ({
        ...seed,
        owner_uid: owner,
        review_status: 'approved',
        author,
      }),
      seedAuthor: { ...seed.author },
    })),
    ...seeds.councils.map((seed): Item => ({
      kind: 'council',
      id: seed.id,
      version: seed.version,
      record: (owner, author) => ({
        ...seed,
        owner_uid: owner,
        review_status: 'approved',
        author,
      }),
      seedAuthor: { ...seed.author },
    })),
  ]
}

async function versionDocs(db: Firestore, kind: Kind, id: string) {
  return (
    await db.collection(COLLECTIONS[kind].versions).where('id', '==', id).get()
  ).docs
}

/**
 * What the move would do, from what the database holds now. Writes nothing.
 * `uid` is the official account's id.
 */
export async function planMove(
  db: Firestore,
  seeds: Seeds,
  uid: string,
): Promise<Plan> {
  const plan = emptyPlan()
  const author = officialAuthor(uid)
  const handOver = (
    group: Op[],
    kind: Kind,
    path: string,
    live: boolean,
    id: string,
  ) =>
    group.push({
      type: 'update',
      path,
      data: { owner_uid: uid, author },
      mark: markOf(kind, live, id),
    })

  for (const item of items(seeds)) {
    const { kind, id } = item
    const label = `${kind} ${id}`
    plan.keys.push(`${kind}_${id}`)
    const livePath = `${COLLECTIONS[kind].live}/${id}`
    const snap = await db.doc(livePath).get()
    const data = snap.data()
    const group: Op[] = []
    let moving = true
    if (!snap.exists) {
      // Never stored (skills and councils live in the source until now).
      // Step 1 stores it with the seed owner, step 3 hands it over.
      plan.prepare.push({
        type: 'set',
        path: livePath,
        data: item.record(SEED_OWNER, item.seedAuthor as never),
        mark: markOf(kind, true, id),
      })
      handOver(group, kind, livePath, true, id)
      bump(plan, `${kind}s to store`)
    } else if (data?.owner_uid === SEED_OWNER) {
      if (kind === 'agent') {
        // Same test the export uses: the stored copy must equal the source.
        let same: boolean
        try {
          const stored = validateAgentRecord(data)
          const expected = seedRecord(
            seeds.agents.find((s) => s.id === id)!,
            stored as AgentRecord,
          )
          same = isDeepStrictEqual(data, expected)
        } catch {
          same = false
        }
        if (!same)
          plan.problems.push(
            `${label}: the stored copy differs from the source. Run the hourly export once, then try again.`,
          )
      } else if (
        !isDeepStrictEqual(
          content(data),
          content(item.record(SEED_OWNER, author)),
        )
      )
        plan.edited.push(label)
      handOver(group, kind, livePath, true, id)
      bump(plan, `${kind}s to hand over`)
    } else if (data?.owner_uid === uid) {
      moving = false
      bump(plan, `${kind}s already moved`)
      if (data.author && !isDeepStrictEqual(data.author, author))
        plan.problems.push(
          `${label}: owned by the account but its author line differs.`,
        )
    } else {
      plan.problems.push(
        `${label}: its address is held by someone else (${String(data?.owner_uid)}). Nothing is changed for it.`,
      )
      continue
    }

    // Versions: owned by the seed owner today (agents), or not stored yet.
    const versions = await versionDocs(db, kind, id)
    let hasCurrent = false
    for (const doc of versions) {
      if (doc.id === `${id}@${item.version}`) hasCurrent = true
      const owner = doc.get('owner_uid')
      if (owner === SEED_OWNER) {
        handOver(
          group,
          kind,
          `${COLLECTIONS[kind].versions}/${doc.id}`,
          false,
          doc.id,
        )
        bump(plan, `${kind} versions to hand over`)
      } else if (owner === uid) bump(plan, `${kind} versions already moved`)
      else
        plan.problems.push(
          `${label}: version ${doc.id} belongs to someone else (${String(owner)}).`,
        )
    }
    if (!hasCurrent) {
      const versionPath = `${COLLECTIONS[kind].versions}/${id}@${item.version}`
      plan.prepare.push({
        type: 'set',
        path: versionPath,
        data: {
          ...item.record(SEED_OWNER, item.seedAuthor as never),
          visibility: 'public',
          review_status: 'approved',
        },
        mark: markOf(kind, false, `${id}@${item.version}`),
      })
      if (moving)
        handOver(group, kind, versionPath, false, `${id}@${item.version}`)
      bump(plan, `${kind} versions to store`)
    }
    if (group.length) plan.handover.push(group)
  }
  if (plan.edited.length)
    plan.problems.push(
      `Stored copies differ from the source for: ${plan.edited.join(', ')}.`,
    )

  // The account's profile and username.
  const profile = await db.doc(`users/${uid}`).get()
  if (!profile.exists)
    plan.problems.push('The account has no profile (users/<uid>).')
  else {
    const handle = String(profile.get('handle'))
    const taken = await db.doc(`handles/${OFFICIAL_HANDLE}`).get()
    if (handle === OFFICIAL_HANDLE) bump(plan, 'username already agentlemon')
    else if (handle !== INTERIM_HANDLE)
      plan.problems.push(
        `The account's username is "${handle}", expected "${INTERIM_HANDLE}" or "${OFFICIAL_HANDLE}".`,
      )
    else if (taken.exists && taken.get('uid') !== uid)
      plan.problems.push(
        `The username "${OFFICIAL_HANDLE}" belongs to someone else.`,
      )
    else {
      plan.profile.push({
        type: 'update',
        path: `users/${uid}`,
        data: { handle: OFFICIAL_HANDLE },
      })
      plan.profile.push({
        type: 'set',
        path: `handles/${OFFICIAL_HANDLE}`,
        data: { uid },
      })
      plan.profile.push({ type: 'delete', path: `handles/${INTERIM_HANDLE}` })
      bump(plan, 'username to change')
    }
  }
  const setting = await db.doc(SETTING_PATH).get()
  const current = setting.get('uid')
  if (typeof current === 'string' && current && current !== uid)
    plan.problems.push('The setting already names a different account.')
  return plan
}

function write(db: Firestore, batch: FirebaseFirestore.WriteBatch, op: Op) {
  const ref = db.doc(op.path)
  if (op.type === 'set') batch.set(ref, op.data)
  else if (op.type === 'update') batch.update(ref, op.data)
  else batch.delete(ref)
  if ('mark' in op && op.mark)
    batch.set(db.doc(op.mark), { revision: randomUUID() })
}

/** Writes ops in atomic batches of at most 200 ops (each may add a marker). */
export async function commitOps(db: Firestore, ops: readonly Op[]) {
  for (let i = 0; i < ops.length; i += 200) {
    const batch = db.batch()
    for (const op of ops.slice(i, i + 200)) write(db, batch, op)
    await batch.commit()
  }
}

export type Stage = 'stored' | 'filled' | 'handed over'

/**
 * Runs the three steps (see the top of this file). `check` is called after
 * each step and throws to stop; the plan is refused when it has problems.
 * Safe to run again: every step only does what is still left.
 */
export async function moveAll(
  db: Firestore,
  seeds: Seeds,
  uid: string,
  options: { email?: string; check?: (stage: Stage) => Promise<void> } = {},
): Promise<Plan> {
  const plan = await planMove(db, seeds, uid)
  if (plan.problems.length)
    throw new Error('Refused: the plan has problems, nothing was written.')
  // 1. Store what only the source holds, and the Verified list.
  await commitOps(db, plan.prepare)
  await db.doc('moderation_state/verification').set(
    {
      verified: FieldValue.arrayUnion(...plan.keys),
      unverified: FieldValue.arrayRemove(...plan.keys),
    },
    { merge: true },
  )
  await options.check?.('stored')
  // 2. Fill the setting.
  await fillSetting(db, uid, options.email)
  await options.check?.('filled')
  // 3. Hand each item over in one atomic write, then the username.
  for (const group of plan.handover) await commitOps(db, group)
  await commitOps(db, plan.profile)
  await options.check?.('handed over')
  return plan
}

/** Fill the one setting. The export reads the starter items from the database from then on. */
export async function fillSetting(db: Firestore, uid: string, email?: string) {
  if (!(await db.doc(`users/${uid}`).get()).exists)
    throw new Error('Refused: the account has no profile.')
  // Every starter record must be stored first, or the export would lose them.
  const missing = await planMove(db, await loadSeeds(), uid)
  if (missing.prepare.length)
    throw new Error('Refused: starter records are not stored yet (step 1).')
  if (email)
    await db.doc(PRIVATE_PATH).set({
      email: email.trim().toLowerCase(),
      previous_handle: INTERIM_HANDLE,
    })
  await db.doc(SETTING_PATH).set({ uid })
}

/** The public items an export would publish, by kind, from a throwaway run. */
export async function exportedIds(): Promise<{
  agents: string[]
  skills: string[]
  councils: string[]
}> {
  const { mkdtemp, readFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = await mkdtemp(join(tmpdir(), 'export-check-'))
  const before = process.env.AGENTLEMON_CATALOG_OUTPUT_DIR
  process.env.AGENTLEMON_CATALOG_OUTPUT_DIR = dir
  try {
    const { exportCatalog } = await import('./export-catalog')
    await exportCatalog()
  } finally {
    if (before === undefined) delete process.env.AGENTLEMON_CATALOG_OUTPUT_DIR
    else process.env.AGENTLEMON_CATALOG_OUTPUT_DIR = before
  }
  const read = async (name: string) =>
    JSON.parse(await readFile(join(dir, name), 'utf8'))
  return {
    agents: (await read('catalog.json')).map((a: { id: string }) => a.id),
    skills: (await read('skills.json')).skills.map((a: { id: string }) => a.id),
    councils: (await read('councils.json')).councils.map(
      (a: { id: string }) => a.id,
    ),
  }
}

function flag(name: string) {
  return process.argv.includes(`--${name}`)
}
function option(name: string) {
  const at = process.argv.indexOf(`--${name}`)
  return at > 0 ? process.argv[at + 1] : undefined
}

export function describe(plan: Plan): string {
  const rows = Object.entries(plan.counts).sort(([a], [b]) =>
    a.localeCompare(b),
  )
  return [
    ...rows.map(([name, n]) => `  ${n}  ${name}`),
    `  ${planSize(plan)}  writes planned`,
    ...plan.problems.map((p) => `PROBLEM: ${p}`),
  ].join('\n')
}

export async function openDb(): Promise<Firestore> {
  const { applicationDefault, initializeApp } =
    await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const app = initializeApp({
    credential: process.env.FIRESTORE_EMULATOR_HOST
      ? undefined
      : applicationDefault(),
    projectId: process.env.GOOGLE_CLOUD_PROJECT ?? 'agentforge-b10db',
  })
  return getFirestore(app)
}

async function main() {
  const uid = option('uid') ?? process.env.OFFICIAL_ACCOUNT_UID
  if (!uid || uid.includes('/'))
    throw new Error('Give the account id with --uid.')
  const db = await openDb()
  const seeds = await loadSeeds()
  const plan = await planMove(db, seeds, uid)
  console.log(describe(plan))
  if (!flag('apply')) {
    console.log(
      'Counts only. Nothing was written. Add --apply to move the records.',
    )
    if (plan.problems.length) process.exitCode = 1
    return
  }
  const baseline = await exportedIds()
  console.log(
    `Export before: ${baseline.agents.length} agents, ${baseline.skills.length} skills, ${baseline.councils.length} councils.`,
  )
  await moveAll(db, seeds, uid, {
    email: process.env.OFFICIAL_ACCOUNT_EMAIL,
    async check(stage) {
      const now = await exportedIds()
      const same = JSON.stringify(now) === JSON.stringify(baseline)
      console.log(`After "${stage}": export ${same ? 'unchanged' : 'DIFFERS'}.`)
      if (!same)
        throw new Error(
          `Stopped after "${stage}": the public list changed. Run scripts/officialAccountUndo.ts to go back.`,
        )
    },
  })
  console.log('Done. The starter items belong to the official account.')
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Move failed')
    process.exitCode = 1
  })
