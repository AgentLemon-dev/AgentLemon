// Hands the starter items back to the seed owner and empties the one setting.
// The reverse of scripts/officialAccountMove.ts. See docs/OFFICIAL_ACCOUNT.md.
//
//   tsx scripts/officialAccountUndo.ts --uid <uid>                  counts only
//   tsx scripts/officialAccountUndo.ts --uid <uid> --apply          hand back, then empty
//   ... --allow-edits   also when the account changed items since the move.
//                       Edits stop being shown, items go back to public, and
//                       waiting edits are discarded. Agents: the next export
//                       overwrites the stored copy with the source. Skills and
//                       councils: the stored copy stays until another move
//                       replaces it. Copy anything you want to keep first.
//   ... --check-export  after emptying, run the export into a temp folder
//
// The order is fixed: records go back first, and the setting is emptied only
// when no starter item is left in the account's hands. While the records are
// back and the setting is still filled, the export keeps showing them (the seed
// owner is accepted in filled mode), so there is no gap.
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Firestore } from 'firebase-admin/firestore'
import {
  COLLECTIONS,
  commitOps,
  describe,
  loadSeeds,
  openDb,
  type Op,
  type Plan,
  type Seeds,
} from './officialAccountMove'
import {
  INTERIM_HANDLE,
  OFFICIAL_HANDLE,
  PRIVATE_PATH,
  SEED_OWNER,
  SETTING_PATH,
} from './officialAccount'
import { isDeepStrictEqual } from 'node:util'

type Kind = keyof typeof COLLECTIONS

function seedItems(seeds: Seeds) {
  return [
    ...seeds.agents.map((s) => ({ kind: 'agent' as Kind, s })),
    ...seeds.skills.map((s) => ({ kind: 'skill' as Kind, s })),
    ...seeds.councils.map((s) => ({ kind: 'council' as Kind, s })),
  ]
}

/** What the undo would do. Writes nothing. */
export async function planUndo(
  db: Firestore,
  seeds: Seeds,
  uid: string,
  allowEdits = false,
): Promise<Plan> {
  const plan: Plan = {
    prepare: [],
    handover: [],
    profile: [],
    counts: {},
    problems: [],
    edited: [],
    hashes: {},
    notes: [],
  }
  const bump = (name: string) =>
    (plan.counts[name] = (plan.counts[name] ?? 0) + 1)
  for (const { kind, s } of seedItems(seeds)) {
    const livePath = `${COLLECTIONS[kind].live}/${s.id}`
    const snap = await db.doc(livePath).get()
    const group: Op[] = []
    const hand = (path: string, mark: string, also: object = {}) =>
      group.push({
        type: 'update',
        path,
        data: { owner_uid: SEED_OWNER, author: { ...s.author }, ...also },
        mark,
      } satisfies Op)
    const label = `${kind} ${s.id}`
    const markLive = `export_sources/${COLLECTIONS[kind].live}/changes/${s.id}`
    if (snap.exists && snap.get('owner_uid') === uid) {
      // A hidden starter would drop out of the export, and a council that
      // uses it would stop every export. Starters go back public and approved.
      const stored = snap.data() ?? {}
      const hidden =
        stored.visibility !== 'public' || stored.review_status !== 'approved'
      hand(livePath, markLive, {
        visibility: 'public',
        review_status: 'approved',
        // Only where the record has the list: skills and councils reject
        // fields they do not know, and the export would drop them.
        ...('shared_with' in stored ? { shared_with: [] } : {}),
      })
      bump(`${kind}s to hand back`)
      // Edited on the site since the move? Then the source would win again.
      const omit = (value: Record<string, unknown>) =>
        Object.fromEntries(
          Object.entries(value).filter(
            ([key]) => !['owner_uid', 'author', 'stats'].includes(key),
          ),
        )
      const rest = omit(stored)
      const seedRest = omit(s as unknown as Record<string, unknown>)
      const comparable = (value: Record<string, unknown>) =>
        Object.fromEntries(
          Object.entries(value).filter(
            ([key]) =>
              !['review_status', 'visibility', 'shared_with'].includes(key),
          ),
        )
      if (hidden || !isDeepStrictEqual(comparable(rest), comparable(seedRest)))
        plan.edited.push(label)
    } else if (snap.exists && snap.get('owner_uid') === SEED_OWNER)
      bump(`${kind}s already back`)
    else if (!snap.exists) bump(`${kind}s not stored (nothing to hand back)`)
    else
      plan.problems.push(
        `${kind} ${s.id}: held by someone else (${String(snap.get('owner_uid'))}).`,
      )
    const versions = await db
      .collection(COLLECTIONS[kind].versions)
      .where('id', '==', s.id)
      .get()
    for (const doc of versions.docs) {
      if (doc.get('owner_uid') === uid) {
        hand(
          `${COLLECTIONS[kind].versions}/${doc.id}`,
          `export_sources/${COLLECTIONS[kind].versions}/changes/${doc.id}`,
        )
        bump(`${kind} versions to hand back`)
      }
    }
    // An edit still waiting for review would be stuck once the item is back.
    const editPath = `${kind}_edits/${s.id}`
    const waiting = await db.doc(editPath).get()
    if (waiting.exists && waiting.get('owner_uid') === uid) {
      group.push({ type: 'delete', path: editPath })
      bump(`${kind} waiting edits to discard`)
      if (!allowEdits)
        plan.problems.push(
          `${label}: an edit is waiting for review. Approve or withdraw it first, or add --allow-edits to discard it.`,
        )
    }
    if (group.length) plan.handover.push(group)
  }
  if (plan.edited.length && !allowEdits)
    plan.problems.push(
      `Changed since the move (the source would win again): ${plan.edited.join(', ')}. Add --allow-edits to accept that.`,
    )
  // The username goes back to the interim one, if the move changed it.
  const profile = await db.doc(`users/${uid}`).get()
  if (profile.exists && profile.get('handle') === OFFICIAL_HANDLE) {
    const interim = await db.doc(`handles/${INTERIM_HANDLE}`).get()
    // Handing the items back matters more than the username.
    if (interim.exists && interim.get('uid') !== uid)
      plan.notes.push(
        `The username "${INTERIM_HANDLE}" is taken, so the account keeps "${OFFICIAL_HANDLE}".`,
      )
    else {
      plan.profile.push({
        type: 'update',
        path: `users/${uid}`,
        data: { handle: INTERIM_HANDLE },
      })
      plan.profile.push({
        type: 'set',
        path: `handles/${INTERIM_HANDLE}`,
        data: { uid },
      })
      plan.profile.push({ type: 'delete', path: `handles/${OFFICIAL_HANDLE}` })
      bump('username to change back')
    }
  }
  return plan
}

/** Anything of the starter set still in the account's hands? */
export async function stillHeld(db: Firestore, seeds: Seeds, uid: string) {
  let held = 0
  for (const { kind, s } of seedItems(seeds)) {
    if (
      (await db.doc(`${COLLECTIONS[kind].live}/${s.id}`).get()).get(
        'owner_uid',
      ) === uid
    )
      held++
    const versions = await db
      .collection(COLLECTIONS[kind].versions)
      .where('id', '==', s.id)
      .where('owner_uid', '==', uid)
      .get()
    held += versions.size
  }
  return held
}

export async function undo(
  db: Firestore,
  seeds: Seeds,
  uid: string,
  options: { apply: boolean; allowEdits?: boolean },
): Promise<Plan> {
  const plan = await planUndo(db, seeds, uid, options.allowEdits)
  if (!options.apply) return plan
  if (plan.problems.length)
    throw new Error('Refused: the plan has problems, nothing was written.')
  for (const group of plan.handover) await commitOps(db, group)
  await commitOps(db, plan.profile)
  // The setting is emptied last, and only when nothing is left to hand back.
  const held = await stillHeld(db, seeds, uid)
  if (held > 0)
    throw new Error(
      `Refused to empty the setting: ${held} starter records are still in the account's hands.`,
    )
  await db.doc(SETTING_PATH).delete()
  await db.doc(PRIVATE_PATH).delete()
  return plan
}

const flag = (name: string) => process.argv.includes(`--${name}`)
const option = (name: string) => {
  const at = process.argv.indexOf(`--${name}`)
  return at > 0 ? process.argv[at + 1] : undefined
}

async function main() {
  const uid = option('uid') ?? process.env.OFFICIAL_ACCOUNT_UID
  if (!uid || uid.includes('/'))
    throw new Error('Give the account id with --uid.')
  const db = await openDb()
  const seeds = await loadSeeds()
  const plan = await undo(db, seeds, uid, {
    apply: flag('apply'),
    allowEdits: flag('allow-edits'),
  })
  console.log(describe(plan))
  if (!flag('apply')) {
    console.log(
      'Counts only. Nothing was written. Add --apply to hand the records back.',
    )
    if (plan.problems.length) process.exitCode = 1
    return
  }
  console.log('Records handed back and the setting emptied.')
  if (flag('check-export')) {
    const dir = await mkdtemp(join(tmpdir(), 'export-check-'))
    process.env.AGENTLEMON_CATALOG_OUTPUT_DIR = dir
    const { exportCatalog } = await import('./export-catalog')
    await exportCatalog()
    const catalog = JSON.parse(
      await readFile(join(dir, 'catalog.json'), 'utf8'),
    ) as unknown[]
    console.log(
      `The hourly export still runs: ${catalog.length} public agents written to a temp folder.`,
    )
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : 'Undo failed')
    process.exitCode = 1
  })
