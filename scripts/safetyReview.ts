// Automatic safety review (docs/SAFETY_REVIEW.md). A scheduled job signs in as
// a bot admin, so the same security rules and the same review code as the Review
// page apply. It reads public items waiting for review, first come first
// served, asks a free model API for a verdict, and approves, rejects or hands
// the item to a person. It skips admins' own items. If the model has no free
// quota left, the item simply waits for the next run.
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
import { callGroq } from './groqClient'
import type { AiResult } from './groqClient'

export const BOT_UID = 'safety-bot'
export const MAX_PER_RUN = 15

export interface Candidate {
  kind: ReviewKind
  id: string
  /** True when this is a pending edit of an item that is already live. */
  edit: boolean
  record: ReviewRecord & { owner_uid?: string }
  waitingSince: string
}
export interface StoredReview {
  state: 'queued' | 'approved' | 'rejected' | 'unsure'
  content_hash: string
}
export interface Deps {
  list(): Promise<Candidate[]>
  isAdmin(uid: string): Promise<boolean>
  getReview(key: string): Promise<StoredReview | null>
  setReview(key: string, data: Record<string, unknown>): Promise<void>
  approve(c: Candidate): Promise<void>
  reject(c: Candidate): Promise<void>
  ask(messages: { role: string; content: string }[]): Promise<AiResult>
  log(line: string): void
}
export interface Summary {
  approved: number
  rejected: number
  unsure: number
  waiting: number
}

export const reviewKey = (c: Pick<Candidate, 'kind' | 'id'>) =>
  `${c.kind}_${c.id}`

export async function runReview(deps: Deps): Promise<Summary> {
  const summary: Summary = { approved: 0, rejected: 0, unsure: 0, waiting: 0 }
  const queue = (await deps.list()).sort((a, b) =>
    a.waitingSince.localeCompare(b.waitingSince),
  )
  let handled = 0
  for (const c of queue) {
    if (c.record.owner_uid && (await deps.isAdmin(c.record.owner_uid))) {
      // Admins skip the AI check. Their items still need publishing, so the
      // bot approves them; the store's own secret and private data check runs.
      try {
        await deps.approve(c)
        summary.approved += 1
        deps.log(`${reviewKey(c)} approved: owner is an admin`)
      } catch (error) {
        deps.log(`${reviewKey(c)} left for a person: ${String(error)}`)
      }
      continue
    }
    const key = reviewKey(c)
    const text = reviewText(c.kind, c.record)
    const hash = contentHash(text)
    const seen = await deps.getReview(key)
    // A person already has this exact text; do not ask the model again.
    if (seen?.content_hash === hash && seen.state === 'unsure') continue
    if (handled >= MAX_PER_RUN) {
      summary.waiting += 1
      continue
    }
    const base = {
      kind: c.kind,
      item_id: c.id,
      owner_uid: c.record.owner_uid ?? null,
      edit: c.edit,
      content_hash: hash,
      linter_version: LINTER_VERSION,
    }
    const lint = lintFor(c.kind, c.record)
    let outcome: Outcome
    let reasons: Reason[]
    let model: string | null = null
    if (lint.findings.some((f) => f.severity === 'block')) {
      ;({ outcome, reasons } = decide(lint, null))
    } else {
      const chunks = splitText(text)
      if (chunks.length > MAX_CHUNKS) {
        // Too long to read in full automatically. A person reads it; nothing
        // after a cut is ever waved through.
        ;({ outcome, reasons } = decide(lint, {
          verdict: 'unsure',
          reasons: [
            {
              quote: '',
              why: 'This item is too long for the automatic review, so a person will read it.',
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
            deps.log(`${reviewKey(c)} waits: ${answer.detail}`)
            if (seen?.content_hash !== hash)
              await deps.setReview(key, {
                ...base,
                state: 'queued',
                reasons: [],
                model: null,
                reviewed_at: new Date().toISOString(),
              })
            summary.waiting += 1
            // Out of free quota or the service is down: the rest wait too.
            summary.waiting += queue.length - queue.indexOf(c) - 1
            stopped = true
            break
          }
          model = answer.model
          deps.log(
            `${reviewKey(c)} reviewed by ${model}; remaining requests ${answer.limits.remainingRequests ?? '?'}, tokens ${answer.limits.remainingTokens ?? '?'}`,
          )
          verdicts.push(parseVerdict(answer.content, chunk))
        }
        if (stopped) break
        ;({ outcome, reasons } = decide(lint, combineVerdicts(verdicts)))
      }
    }
    handled += 1
    const stored = (state: StoredReview['state']) =>
      deps.setReview(key, {
        ...base,
        state,
        reasons,
        model,
        reviewed_at: new Date().toISOString(),
      })
    if (outcome === 'approve') {
      try {
        await deps.approve(c)
        await stored('approved')
        summary.approved += 1
      } catch (error) {
        // The review code refuses what a person must look at (for example a
        // personal location the privacy check found). Never force it through.
        reasons = [
          {
            quote: '',
            why: `A person needs to look at this: ${(error as Error).message}`,
            fix: '',
          },
        ]
        await stored('unsure')
        summary.unsure += 1
      }
    } else if (outcome === 'reject') {
      await stored('rejected')
      await deps.reject(c)
      summary.rejected += 1
    } else {
      await stored('unsure')
      summary.unsure += 1
    }
    deps.log(`${key}: ${outcome}`)
  }
  return summary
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

  const adminCache = new Map<string, boolean>()
  const summary = await runReview({
    list: () => listCandidates(stores),
    async isAdmin(uid) {
      if (!adminCache.has(uid))
        adminCache.set(uid, (await adminDb.doc(`admins/${uid}`).get()).exists)
      return adminCache.get(uid)!
    },
    async getReview(key) {
      const snap = await getDoc(doc(db, 'safety_reviews', key))
      return snap.exists() ? (snap.data() as StoredReview) : null
    },
    async setReview(key, data) {
      await setDoc(doc(db, 'safety_reviews', key), data)
    },
    approve: (c) => decideOnItem(stores, c, 'approved'),
    reject: (c) => decideOnItem(stores, c, 'rejected'),
    ask: (messages) => callGroq(apiKey, messages),
    log: (line) => console.log(line),
  })
  console.log(`Safety review finished: ${JSON.stringify(summary)}`)
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `changed=${summary.approved + summary.rejected}\n`,
    )
  process.exit(0)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
