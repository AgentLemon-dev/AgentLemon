// Moves the 97 starter items (44 agents, 42 skills, 11 councils) from the seed
// owner to the official AgentLemon account, so they can be edited on the site.
// See docs/OFFICIAL_ACCOUNT.md. Nothing here runs on its own.
//
//   tsx scripts/officialAccountMove.ts           counts only
//   tsx scripts/officialAccountMove.ts --apply   move, in three steps
//
// The account is whoever the setting names, or before that whoever holds the
// username agentlemonhq. `--uid <uid>` names it instead. The workflow
// .github/workflows/official-account.yml runs both commands.
//
// Counts only is the default. It stops (exit 1, nothing written) when anything
// is off. Every step can be run again: it finds what is already done. Admin
// access is needed (the same credentials as the export). The account's email
// is read from OFFICIAL_ACCOUNT_EMAIL and goes into the database only.
//
// --apply also needs that account to exist in sign-in, be enabled, and have the
// confirmed email OFFICIAL_ACCOUNT_EMAIL.
//
// The username agentlemonhq stays held by the account after the move, so nobody
// else can claim it and the undo can always give it back.
//
// The three steps keep the public catalog the same at every point, because the
// hourly export can run between any two writes:
//   1. Store the starter items that live only in the source (skills, councils)
//      and the Verified list with a fingerprint of each item's text, still
//      owned by the seed owner. Nothing changes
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
import { itemHash } from './verificationGate'
import { reportForeign, type Foreign } from './officialAccountForeign'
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
  /** Undo only: items the account changed since the move. */
  edited: string[]
  /**
   * Fingerprints of the source text by key (agent_<id>, skill_<id>,
   * council_<id>), for the Verified list. Empty once the setting is filled:
   * from then on the safety review owns the verdicts.
   */
  hashes: Record<string, string>
  /** Things worth knowing that stop nothing. */
  notes: string[]
  /** Move only: versions on starter addresses that another account published. */
  foreign: Foreign[]
}

const emptyPlan = (): Plan => ({
  prepare: [],
  handover: [],
  profile: [],
  counts: {},
  problems: [],
  edited: [],
  hashes: {},
  notes: [],
  foreign: [],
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

/** What a stored record holds apart from its owner and its counts. */
function content(data: Record<string, unknown>) {
  const { owner_uid: _owner, author: _author, stats: _stats, ...rest } = data
  void _owner
  void _author
  void _stats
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
  const current = (await db.doc(SETTING_PATH).get()).get('uid')
  // Filled: an earlier run got past step 1, so every starter has been stored.
  const filled = current === uid
  if (typeof current === 'string' && current && !filled)
    plan.problems.push('The setting already names a different account.')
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
    if (!filled)
      plan.hashes[`${kind}_${id}`] = itemHash(kind, seedOf(seeds, kind, id))
    const livePath = `${COLLECTIONS[kind].live}/${id}`
    const snap = await db.doc(livePath).get()
    const data = snap.data()
    const group: Op[] = []
    let moving = true
    // A seed-owned record the source has moved past (or that an undo handed
    // back with site edits in it) is brought back to the source.
    let refresh: Record<string, unknown> | undefined
    if (!snap.exists && filled) {
      bump(plan, `${kind}s deleted since the move (left alone)`)
      continue
    } else if (!snap.exists) {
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
      if (data.visibility !== 'public' || data.review_status !== 'approved') {
        plan.problems.push(
          `${label}: the stored copy is not public and approved. Find out why before moving it.`,
        )
        continue
      }
      let fresh: Record<string, unknown>
      if (kind === 'agent') {
        let stored: AgentRecord
        try {
          stored = validateAgentRecord(data) as AgentRecord
        } catch {
          plan.problems.push(`${label}: the stored copy is not a valid agent.`)
          continue
        }
        fresh = {
          ...seedRecord(
            seeds.agents.find((s) => s.id === id)!,
            stored,
          ),
        }
      } else
        fresh = {
          ...item.record(SEED_OWNER, item.seedAuthor as never),
          ...(data.stats ? { stats: data.stats } : {}),
        }
      if (!isDeepStrictEqual(content(data), content(fresh))) {
        refresh = fresh
        plan.prepare.push({
          type: 'set',
          path: livePath,
          data: fresh,
          mark: markOf(kind, true, id),
        })
        bump(plan, `${kind}s to refresh from the source`)
      }
      handOver(group, kind, livePath, true, id)
      bump(plan, `${kind}s to hand over`)
    } else if (data?.owner_uid === uid) {
      moving = false
      bump(plan, `${kind}s already moved`)
      // The name can differ: the account may change its own.
      if (data.author && data.author.uid !== uid)
        plan.problems.push(
          `${label}: owned by the account but its author line differs.`,
        )
    } else {
      plan.problems.push(
        `${label}: its address is held by someone else. Nothing is changed for it.`,
      )
      continue
    }

    // Versions: owned by the seed owner today (agents), or not stored yet.
    const versions = await versionDocs(db, kind, id)
    let hasCurrent = false
    for (const doc of versions) {
      const owner = doc.get('owner_uid')
      if (doc.id === `${id}@${item.version}`) {
        hasCurrent = true
        // Same version number, different text: the stored snapshot follows too.
        if (refresh && kind !== 'agent' && owner === SEED_OWNER)
          plan.prepare.push({
            type: 'set',
            path: `${COLLECTIONS[kind].versions}/${doc.id}`,
            data: {
              ...item.record(SEED_OWNER, item.seedAuthor as never),
              visibility: 'public',
              review_status: 'approved',
            },
            mark: markOf(kind, false, doc.id),
          })
      }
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
      else {
        plan.problems.push(
          `${label}: version ${doc.id} belongs to someone else.`,
        )
        plan.foreign.push({
          kind,
          id,
          version: doc.id.slice(id.length + 1),
          owner: String(owner),
          data: doc.data(),
        })
      }
    }
    // A record already moved keeps the versions the account has published.
    if (!hasCurrent && (moving || !filled)) {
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
      bump(plan, 'username to change')
    }
  }
  return plan
}

function seedOf(seeds: Seeds, kind: Kind, id: string) {
  const list: readonly (AgentManifest | SkillManifest | CouncilManifest)[] =
    kind === 'agent'
      ? seeds.agents
      : kind === 'skill'
        ? seeds.skills
        : seeds.councils
  return list.find((s) => s.id === id)!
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

/** What the sign-in system says about an account (firebase-admin Auth fits). */
export interface AccountLookup {
  getUser(uid: string): Promise<{
    email?: string
    emailVerified: boolean
    disabled: boolean
  }>
}

/** Why this sign-in account must not become the official one. Empty when fine. */
export async function accountProblems(
  auth: AccountLookup,
  uid: string,
  email: string,
): Promise<string[]> {
  let user: Awaited<ReturnType<AccountLookup['getUser']>>
  try {
    user = await auth.getUser(uid)
  } catch {
    return ['No sign-in account with this id could be read.']
  }
  const problems: string[] = []
  if (user.disabled) problems.push('The sign-in account is disabled.')
  if (!user.emailVerified)
    problems.push('The sign-in account has not confirmed its email.')
  if ((user.email ?? '').toLowerCase() !== email.trim().toLowerCase())
    problems.push('The sign-in email is not OFFICIAL_ACCOUNT_EMAIL.')
  return problems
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
  options: {
    email?: string
    auth?: AccountLookup
    check?: (stage: Stage) => Promise<void>
  },
): Promise<Plan> {
  const { email, auth } = options
  if (!email?.trim() || !auth)
    throw new Error('Refused: give the account email (OFFICIAL_ACCOUNT_EMAIL).')
  const wrong = await accountProblems(auth, uid, email)
  if (wrong.length) throw new Error(`Refused: ${wrong.join(' ')}`)
  const plan = await planMove(db, seeds, uid)
  if (plan.problems.length)
    throw new Error('Refused: the plan has problems, nothing was written.')
  // 1. Store what only the source holds, and the Verified list.
  await commitOps(db, plan.prepare)
  const keys = Object.keys(plan.hashes)
  if (keys.length)
    await db.doc('moderation_state/verification').set(
      {
        verified: FieldValue.arrayUnion(...keys),
        unverified: FieldValue.arrayRemove(...keys),
        hashes: plan.hashes,
      },
      { merge: true },
    )
  await options.check?.('stored')
  // 2. Fill the setting.
  await fillSetting(db, seeds, uid, email)
  await options.check?.('filled')
  // 3. Hand each item over in one atomic write, then the username.
  for (const group of plan.handover) await commitOps(db, group)
  await commitOps(db, plan.profile)
  await options.check?.('handed over')
  return plan
}

/** Fill the one setting. The export reads the starter items from the database from then on. */
export async function fillSetting(
  db: Firestore,
  seeds: Seeds,
  uid: string,
  email: string,
) {
  if (!(await db.doc(`users/${uid}`).get()).exists)
    throw new Error('Refused: the account has no profile.')
  // Every starter record must be stored first, or the export would lose them.
  const missing = await planMove(db, seeds, uid)
  if (missing.prepare.length)
    throw new Error('Refused: starter records are not stored yet (step 1).')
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

/** The account to act on: the one given, the setting's, or agentlemonhq's. */
export async function resolveUid(db: Firestore, given?: string) {
  const uid =
    given ||
    (await db.doc(SETTING_PATH).get()).get('uid') ||
    (await db.doc(`handles/${INTERIM_HANDLE}`).get()).get('uid')
  if (typeof uid !== 'string' || !uid)
    throw new Error(
      `No account has the username ${INTERIM_HANDLE} yet. Sign up, take that username, then run this again.`,
    )
  if (uid.includes('/')) throw new Error('That is not an account id.')
  return uid
}

export function describe(plan: Plan): string {
  const rows = Object.entries(plan.counts).sort(([a], [b]) =>
    a.localeCompare(b),
  )
  return [
    ...rows.map(([name, n]) => `  ${n}  ${name}`),
    `  ${planSize(plan)}  writes planned`,
    ...plan.notes.map((n) => `NOTE: ${n}`),
    ...plan.problems.map((p) => `PROBLEM: ${p}`),
  ].join('\n')
}

export async function openDb(): Promise<Firestore> {
  const { applicationDefault, initializeApp } =
    await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const app = initializeApp({
    // The key must be absent, not undefined, or the SDK refuses the options.
    ...(process.env.FIRESTORE_EMULATOR_HOST
      ? {}
      : { credential: applicationDefault() }),
    projectId: process.env.GOOGLE_CLOUD_PROJECT ?? 'agentforge-b10db',
  })
  return getFirestore(app)
}

async function main() {
  const db = await openDb()
  const uid = await resolveUid(
    db,
    option('uid') ?? process.env.OFFICIAL_ACCOUNT_UID,
  )
  const seeds = await loadSeeds()
  const plan = await planMove(db, seeds, uid)
  const email = process.env.OFFICIAL_ACCOUNT_EMAIL
  const { getAuth } = await import('firebase-admin/auth')
  const auth = getAuth()
  if (email?.trim())
    plan.problems.push(...(await accountProblems(auth, uid, email)))
  else plan.notes.push('--apply also needs OFFICIAL_ACCOUNT_EMAIL to be set.')
  console.log(describe(plan))
  for (const line of await reportForeign(db, seeds, plan.foreign))
    console.log(`OLD: ${line}`)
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
    email,
    auth,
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
