// Automatic safety review (docs/SAFETY_REVIEW.md). A scheduled job signs in as
// a bot admin, so the same security rules and the same review code as the Review
// page apply. It reads public items waiting for review, first come first
// served, asks a free model API for a verdict, and approves, rejects or hands
// the item to a person. Items of administrators and of the official account go
// through the same check as everyone else's. If the model has no free quota
// left, the item simply waits for the next run.
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import {
  buildMessages,
  combineVerdicts,
  MAX_CHUNKS,
  splitText,
  contentHash,
  decide,
  lintFor,
  LINTER_VERSION,
  parseVerdict,
  reviewText,
  scanNotes,
} from './aiReview'
import type {
  Outcome,
  Reason,
  ReviewKind,
  ReviewRecord,
  Verdict,
} from './aiReview'
import { errorCode } from './accountErasure'
import { callGroq } from './groqClient'
import { dropStaleVotes } from './staleVotes'
import { holdId } from './moderationWatch'
import { isReservedFor, reservedIdMessage } from '../src/lib/reservedIds'
import {
  backfillQueued,
  fillMissingHashes,
  finishRecheck,
  finishRequest,
  listToRecheck,
  listToVerify,
  recordVerdict,
  removedUnchanged,
} from './reviewQueue'
import type { AiResult } from './groqClient'
import { fetchCandidates, firestoreSeoStore, nameMissing } from './seoNames'

export const BOT_UID = 'safety-bot'
export const MAX_PER_RUN = 15
export const MAX_PUBLISH_PER_RUN = 50

export interface Candidate {
  kind: ReviewKind
  id: string
  /** True when this is a pending edit of an item that is already live. */
  edit: boolean
  record: ReviewRecord & { owner_uid?: string }
  waitingSince: string
  /** Verified before any model read it; keeps the badge until it has an answer. */
  recheck?: boolean
}
export interface StoredReview {
  reasons?: Reason[]
  state: 'queued' | 'approved' | 'rejected' | 'unsure'
  content_hash: string
}
export interface Deps {
  /** Public items and edits waiting to go live. */
  list(): Promise<Candidate[]>
  /** True when reports took this item down. Only a person puts it back. */
  isHeld(c: Candidate): Promise<boolean>
  /** Live items with no final verdict yet, plus items whose author asked again. */
  listToVerify(): Promise<Candidate[]>
  /** Live Verified items no model has read yet. They go after everything else. */
  listToRecheck?(): Promise<Candidate[]>
  /** Called once an item has its verdict; clears the author's request. */
  finish(c: Candidate): Promise<void>
  /**
   * The official account's id (official_account/current), or null when none is
   * set. Its items may sit on a sample's address; nobody else's may.
   */
  officialUid?: string | null
  getReview(key: string): Promise<StoredReview | null>
  /**
   * When the item's version number already has a frozen public snapshot (it
   * was public before and changed since), move it to the next free patch
   * version and return that version. Null when nothing needed moving.
   */
  freeVersion?(c: Candidate): Promise<string | null>
  setReview(key: string, data: Record<string, unknown>): Promise<void>
  approve(c: Candidate): Promise<void>
  reject(c: Candidate): Promise<void>
  ask(messages: { role: string; content: string }[]): Promise<AiResult>
  log(line: string): void
}
export interface Summary {
  /** Went public this run, as Pending verification. */
  published: number
  approved: number
  rejected: number
  unsure: number
  waiting: number
  /** Passed a recheck. The badge did not change, so nothing needs a rebuild. */
  rechecked: number
}

export const reviewKey = (c: Pick<Candidate, 'kind' | 'id'>) =>
  `${c.kind}_${c.id}`

/**
 * Actions logs of this repository are public, so a refusal is logged only when
 * it is one of the review code's own fixed messages, which quote nothing from
 * the item. Anything else stays out of the log.
 */
const SAFE_REASONS = [
  'Review and remove personal information in the publishing step before sharing.',
  'Skill does not exist',
  'Agent does not exist',
  'Council does not exist',
  'Skill id mismatch',
  'Agent id mismatch',
  'Missing or insufficient permissions.',
  'This item changed. Reload it before sharing.',
]
export function safeReason(message: string): string {
  const text = message.replace(/^A person needs to look at this: /, '')
  const hit = SAFE_REASONS.find((reason) => text.includes(reason))
  return hit ?? 'reason not logged; see the item card'
}

export async function runReview(deps: Deps): Promise<Summary> {
  const summary: Summary = {
    published: 0,
    approved: 0,
    rejected: 0,
    unsure: 0,
    waiting: 0,
    rechecked: 0,
  }
  const base = (c: Candidate, hash: string) => ({
    kind: c.kind,
    item_id: c.id,
    owner_uid: c.record.owner_uid ?? null,
    edit: c.edit,
    content_hash: hash,
    linter_version: LINTER_VERSION,
  })
  const save = (
    c: Candidate,
    hash: string,
    state: StoredReview['state'],
    reasons: Reason[],
    model: string | null,
  ) =>
    deps.setReview(reviewKey(c), {
      ...base(c, hash),
      state,
      reasons,
      model,
      reviewed_at: new Date().toISOString(),
    })

  // Step 1: publish. An item that clears the key check goes public right away
  // as "Pending verification". Nothing here asks the model.
  const pending = (await deps.list()).sort((a, b) =>
    a.waitingSince.localeCompare(b.waitingSince),
  )
  for (const c of pending.slice(0, MAX_PUBLISH_PER_RUN)) {
    // Held after reports shows as pending too. It stays down until a person
    // restores it on the Review page.
    if (await deps.isHeld(c)) continue
    const key = reviewKey(c)
    const text = reviewText(c.kind, c.record)
    const hash = contentHash(text)
    const lint = lintFor(c.kind, c.record)
    if (isReservedFor(c.kind, c.id, c.record.owner_uid, deps.officialUid)) {
      // A sample's address: the catalog would keep the sample and drop this
      // item, so it would be public but impossible to find. Tell the author.
      const reasons = [
        { quote: '', why: reservedIdMessage(c.kind, c.id), fix: '' },
      ]
      await save(c, hash, 'rejected', reasons, null)
      await deps.reject(c)
      summary.rejected += 1
      deps.log(`${key}: held back, the id belongs to an AgentLemon sample`)
      continue
    }
    if (lint.findings.some((f) => f.severity === 'block')) {
      // A real key in the text: never published.
      const { reasons } = decide(lint, null)
      await save(c, hash, 'rejected', reasons, null)
      await deps.reject(c)
      summary.rejected += 1
      deps.log(`${key}: held back, ${reasons[0]?.why ?? 'blocked'}`)
      continue
    }
    // Queue the check BEFORE the edit goes live. This drops the item from the
    // Verified list and records the fingerprint of the new text, so if the job
    // stops right after publishing, the item is already waiting for a check and
    // never shows a Verified badge for text nobody read.
    // An item a person already has to look at, with unchanged text, keeps that
    // record, so a refusal below does not count twice.
    const before = await deps.getReview(key)
    const waitsForPerson =
      before?.state === 'unsure' && before.content_hash === hash
    if (!waitsForPerson) await save(c, hash, 'queued', [], null)
    try {
      try {
        await deps.approve(c)
      } catch (first) {
        // A version number can be published only once. An item that was
        // public before and changed since is refused; give it the next free
        // patch version and try once more (Aidan, 2026-12-17).
        const before = String(c.record.version ?? '')
        const moved = deps.freeVersion ? await deps.freeVersion(c) : null
        if (!moved) throw first
        deps.log(
          `${key}: version ${before} was already published, now ${moved}`,
        )
        await deps.approve(c)
      }
    } catch (error) {
      // The review code refuses what a person must look at (for example a
      // personal location the privacy check found). Never force it through.
      // Already recorded for this exact text: nothing changed, so it does
      // not count (a count here would rebuild the catalog on every run).
      if (waitsForPerson) {
        deps.log(
          `${key}: still waits for a person (${safeReason(before?.reasons?.[0]?.why ?? '')})`,
        )
        continue
      }
      deps.log(
        `${key}: needs a person (${safeReason((error as Error).message)})`,
      )
      await save(
        c,
        hash,
        'unsure',
        [
          {
            quote: '',
            why: `A person needs to look at this: ${(error as Error).message}`,
            fix: '',
          },
        ],
        null,
      )
      summary.unsure += 1
      continue
    }
    // Live. It was queued above and waits for the check below.
    if (waitsForPerson) await save(c, hash, 'queued', [], null)
    summary.published += 1
    deps.log(`${key}: published`)
  }

  // Step 2: verify what is already live, first come first served.
  // Rechecks go last, so they never hold up a new item.
  const live = (await deps.listToVerify()).sort((a, b) =>
    a.waitingSince.localeCompare(b.waitingSince),
  )
  const queued = new Set(live.map(reviewKey))
  for (const c of (await deps.listToRecheck?.()) ?? [])
    if (!queued.has(reviewKey(c))) live.push(c)
  let handled = 0
  for (const c of live) {
    const key = reviewKey(c)
    const text = reviewText(c.kind, c.record)
    const hash = contentHash(text)
    const seen = await deps.getReview(key)
    if (handled >= MAX_PER_RUN) {
      summary.waiting += 1
      continue
    }
    const lint = lintFor(c.kind, c.record)
    let outcome: Outcome
    let reasons: Reason[]
    let harmful: boolean
    let model: string | null = null
    const chunks = splitText(text)
    if (chunks.length > MAX_CHUNKS) {
      // Too long to read in full automatically. It is never cut and waved
      // through, so the badge stays Unverified.
      ;({ outcome, reasons, harmful } = decide(lint, {
        verdict: 'unsure',
        reasons: [
          {
            quote: '',
            why: 'This item is too long for the automatic review.',
            fix: '',
          },
        ],
      }))
    } else {
      const verdicts: Verdict[] = []
      let stopped = false
      for (const chunk of chunks) {
        const answer = await deps.ask(
          buildMessages(chunk, undefined, scanNotes(lint)),
        )
        if (!answer.ok) {
          deps.log(`${key} waits: ${answer.detail}`)
          if (!c.recheck && seen?.content_hash !== hash)
            await save(c, hash, 'queued', [], null)
          summary.waiting += 1
          // Out of free quota or the service is down: the rest wait too.
          summary.waiting += live.length - live.indexOf(c) - 1
          stopped = true
          break
        }
        model = answer.model
        deps.log(
          `${key} reviewed by ${model}; remaining requests ${answer.limits.remainingRequests ?? '?'}, tokens ${answer.limits.remainingTokens ?? '?'}`,
        )
        verdicts.push(parseVerdict(answer.content, chunk))
      }
      if (stopped) break
      ;({ outcome, reasons, harmful } = decide(lint, combineVerdicts(verdicts)))
    }
    handled += 1
    if (outcome === 'approve') {
      await save(c, hash, 'approved', [], model)
      if (c.recheck) summary.rechecked += 1
      else summary.approved += 1
    } else if (outcome === 'reject') {
      await save(c, hash, 'rejected', reasons, model)
      // Unverified items stay live. Only a harmful one comes down.
      if (harmful) await deps.reject(c)
      summary.rejected += 1
    } else {
      await save(c, hash, 'unsure', reasons, model)
      summary.unsure += 1
    }
    await deps.finish(c)
    deps.log(`${key}: ${outcome}${harmful ? ' (harmful, taken down)' : ''}`)
  }
  return summary
}

/** The free model quota refills every minute. */
const QUOTA_WAIT_MS = 60_000
/** Stop before the next timed run is due. */
const BACKLOG_MS = 4 * 60_000

/**
 * Repeats the review once a minute while items still wait for the model, so a
 * busy hour clears as fast as when the job itself started every minute. Every
 * pass publishes new items first. It stops as soon as one was published or
 * rejected, because the catalog rebuild that shows or removes it for everyone
 * starts after this job.
 */
export async function runUntilClear(
  pass: () => Promise<Summary>,
  sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  now: () => number = Date.now,
): Promise<Summary> {
  const end = now() + BACKLOG_MS
  const total = await pass()
  while (
    total.waiting > 0 &&
    total.published === 0 &&
    total.rejected === 0 &&
    now() + QUOTA_WAIT_MS < end
  ) {
    await sleep(QUOTA_WAIT_MS)
    const { waiting, ...counts } = await pass()
    for (const key of Object.keys(counts) as (keyof typeof counts)[])
      total[key] += counts[key]
    total.waiting = waiting
  }
  return total
}

// ---------------------------------------------------------------------------
// The review code of the Review page, reused as the bot admin.

type Stores = {
  agents: ReturnType<
    typeof import('../src/services/agentStore').createAgentStore
  >
  skills: ReturnType<
    typeof import('../src/services/skillStore').createSkillStore
  >
  councils: ReturnType<
    typeof import('../src/services/councilStore').createCouncilStore
  >
}

async function every<T>(
  next: (after?: string) => Promise<{ items: T[]; cursor: string | null }>,
) {
  const items: T[] = []
  let after: string | undefined
  do {
    const page = await next(after)
    items.push(...page.items)
    after = page.cursor ?? undefined
  } while (after)
  return items
}

/** Every public item or edit waiting for review. */
export async function listCandidates(stores: Stores): Promise<Candidate[]> {
  const out: Candidate[] = []
  const add = (
    kind: ReviewKind,
    edit: boolean,
    records: (ReviewRecord & { id: string; stats?: { updated_at?: string } })[],
  ) =>
    records.forEach((record) =>
      out.push({
        kind,
        id: record.id,
        edit,
        record,
        waitingSince: record.stats?.updated_at ?? '',
      }),
    )
  const { agents, skills, councils } = stores
  add(
    'agent',
    false,
    await every((a) => agents.listReviewQueue('pending', 20, a)),
  )
  add('agent', true, await every((a) => agents.listEditQueue('pending', 20, a)))
  add(
    'skill',
    false,
    await every((a) => skills.listSkillReviewQueue('pending', 20, a)),
  )
  add(
    'skill',
    true,
    await every((a) => skills.listSkillEditQueue('pending', 20, a)),
  )
  add(
    'council',
    false,
    await every((a) => councils.listReview('pending', false, a)),
  )
  add(
    'council',
    true,
    await every((a) => councils.listReview('pending', true, a)),
  )
  return out
}

export async function decideOnItem(
  { agents, skills, councils }: Stores,
  c: Candidate,
  status: 'approved' | 'rejected',
) {
  if (c.kind === 'agent')
    await (c.edit
      ? agents.reviewEdit(c.id, status)
      : agents.reviewAgent(c.id, status))
  else if (c.kind === 'skill')
    await (c.edit
      ? skills.reviewSkillEdit(c.id, status)
      : skills.reviewSkill(c.id, status))
  else await councils.review(c.id, status, c.edit)
}

// ---------------------------------------------------------------------------
// Wiring for the scheduled job. Not run by tests.

const SITE_ORIGIN = 'https://agentlemon.web.app/'

function webConfig() {
  const env = Object.fromEntries(
    readFileSync('.env.production', 'utf8')
      .split('\n')
      .filter((line) => line.includes('='))
      .map((line) => line.split('=') as [string, string]),
  )
  return {
    apiKey: env.VITE_FIREBASE_API_KEY,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    appId: env.VITE_FIREBASE_APP_ID,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  }
}

async function main() {
  const apiKey = process.env.GROQ_API_KEY
  if (!apiKey) {
    console.log('GROQ_API_KEY is not set. Nothing to do.')
    return
  }
  // The web API key only accepts requests from the site's own origin, and Node
  // sends no Referer. Add one so the bot's sign-in is not refused.
  const realFetch = globalThis.fetch
  globalThis.fetch = (input, init) => {
    const headers = new Headers(init?.headers)
    if (!headers.has('referer')) headers.set('referer', SITE_ORIGIN)
    return realFetch(input, { ...init, headers })
  }
  const admin = await import('firebase-admin/app')
  const { getAuth } = await import('firebase-admin/auth')
  const { getFirestore } = await import('firebase-admin/firestore')
  // Signing a custom token needs the key itself. applicationDefault() would
  // call the IAM signBlob API, which is disabled in the project.
  const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS
  const adminApp = admin.initializeApp({
    credential: keyFile
      ? admin.cert(
          JSON.parse((await import('node:fs')).readFileSync(keyFile, 'utf8')),
        )
      : admin.applicationDefault(),
    projectId: process.env.GOOGLE_CLOUD_PROJECT,
  })
  const adminDb = getFirestore(adminApp)
  // The bot is a real admin in the rules, created here with the service account.
  await adminDb
    .doc(`admins/${BOT_UID}`)
    .set({ role: 'safety-bot' }, { merge: true })
  const token = await getAuth(adminApp).createCustomToken(BOT_UID)

  const { initializeApp } = await import('firebase/app')
  const { getAuth: clientAuth, signInWithCustomToken } =
    await import('firebase/auth')
  const {
    getFirestore: clientDb,
    doc,
    getDoc,
    setDoc,
  } = await import('firebase/firestore')
  const app = initializeApp(webConfig())
  await signInWithCustomToken(clientAuth(app), token)
  const db = clientDb(app)

  const { createAgentStore } = await import('../src/services/agentStore')
  const { createSkillStore } = await import('../src/services/skillStore')
  const { createCouncilStore } = await import('../src/services/councilStore')
  const stores = {
    agents: createAgentStore(db, BOT_UID),
    skills: createSkillStore(db, BOT_UID),
    councils: createCouncilStore(db, BOT_UID),
  }

  const backfilled = await backfillQueued(adminDb)
  if (backfilled)
    console.log(`Queued ${backfilled} live items for verification`)
  const official = (await adminDb.doc('official_account/current').get()).get(
    'uid',
  )
  const filled = await fillMissingHashes(adminDb)
  if (filled) console.log(`Stored ${filled} review fingerprints`)
  const deps: Deps = {
    officialUid: typeof official === 'string' && official ? official : null,
    list: () => listCandidates(stores),
    isHeld: async (c) =>
      (await adminDb.doc(`moderation_holds/${holdId(c.kind, c.id)}`).get())
        .exists || (await removedUnchanged(adminDb, c)),
    listToVerify: () => listToVerify(adminDb),
    listToRecheck: () => listToRecheck(adminDb),
    async finish(c) {
      await finishRequest(adminDb, c)
      if (c.recheck) await finishRecheck(adminDb, c)
    },
    async getReview(key) {
      const snap = await getDoc(doc(db, 'safety_reviews', key))
      return snap.exists() ? (snap.data() as StoredReview) : null
    },
    async setReview(key, data) {
      await setDoc(doc(db, 'safety_reviews', key), data)
      await recordVerdict(
        adminDb,
        key,
        String(data.state),
        String(data.content_hash ?? ''),
      )
    },
    async freeVersion(c) {
      if (c.edit) return null
      const current = String(c.record.version ?? '')
      const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(current)
      if (!parts) return null
      const taken = async (version: string) =>
        (await adminDb.doc(`${c.kind}_versions/${c.id}@${version}`).get())
          .exists
      if (!(await taken(current))) return null
      for (let patch = Number(parts[3]) + 1, n = 0; n < 50; patch++, n++) {
        const next = `${parts[1]}.${parts[2]}.${patch}`
        if (await taken(next)) continue
        // Only the version number changes; the item is still pending.
        await adminDb.doc(`${c.kind}s/${c.id}`).update({ version: next })
        c.record = { ...c.record, version: next }
        return next
      }
      return null
    },
    async approve(c) {
      // A new item may sit on a deleted one's address. Clear its old votes
      // before people can vote. The weekly cleanup catches any miss.
      if (!c.edit && c.kind !== 'council')
        await dropStaleVotes(adminDb, `${c.kind}s`, c.id).catch((error) =>
          console.log(`Old votes not cleared: ${errorCode(error)}`),
        )
      await decideOnItem(stores, c, 'approved')
    },
    reject: (c) => decideOnItem(stores, c, 'rejected'),
    ask: (messages) => callGroq(apiKey, messages),
    log: (line) => console.log(line),
  }
  const summary = await runUntilClear(() => runReview(deps))
  console.log(`Safety review finished: ${JSON.stringify(summary)}`)
  // Search names for verified public items (README section 4, 2026-12-22). A
  // failure here never fails the review run: the review above is already done.
  let named = 0
  try {
    const seo = await nameMissing({
      store: firestoreSeoStore(adminDb),
      candidates: (needed) =>
        fetchCandidates(
          process.env.SEO_SOURCE_ORIGIN || SITE_ORIGIN.replace(/\/$/, ''),
          fetch,
          (line) => console.log(line),
          needed,
        ),
      ask: (messages) => callGroq(apiKey, messages),
      log: (line) => console.log(line),
    })
    named = seo.named
    console.log(`Search naming finished: ${JSON.stringify(seo)}`)
  } catch (error) {
    console.log(
      `Search naming skipped: ${error instanceof Error ? error.message : 'unknown error'}`,
    )
  }
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `changed=${summary.published + summary.approved + summary.rejected + summary.unsure + named}\n`,
    )
  process.exit(0)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
