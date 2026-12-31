// Which live items still need an automatic verdict (docs/SAFETY_REVIEW.md).
// Admin SDK only: it runs inside the scheduled review job. Looking up the few
// items that are queued, instead of reading every live item each run, keeps the
// job well inside the free Firestore read quota.
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import { contentHash, reviewText } from './aiReview'
import { readPulled } from '../src/lib/pulled'
import { sameText } from '../src/lib/removedItems'
import type { ReviewKind, ReviewRecord } from './aiReview'
import type { Candidate } from './safetyReview'
import { SEED_OWNER } from './officialAccount'

const COLLECTIONS: Record<ReviewKind, string> = {
  agent: 'agents',
  skill: 'skills',
  council: 'councils',
}
const KINDS = Object.keys(COLLECTIONS) as ReviewKind[]
export const requestKey = (kind: string, id: string) => `${kind}_${id}`

async function pulledKeys(db: Firestore) {
  return readPulled((await db.doc('pulled_items/current').get()).data())
}

/**
 * True when a pending item is the very text that was removed as harmful, for
 * example after its author switched it to Only me and back. It stays down
 * until a reviewer restores it (README section 4, 2026-12-31).
 */
export async function removedUnchanged(db: Firestore, c: Candidate) {
  if (c.edit || !(await pulledKeys(db)).has(`${c.kind}:${c.id}`)) return false
  const note = await db.doc(`removed_items/${requestKey(c.kind, c.id)}`).get()
  const version = note.get('version') ?? c.record.version
  const snapshot = (
    await db.doc(`${c.kind}_versions/${c.id}@${version}`).get()
  ).data()
  // A new version number on the same text is still the same text.
  return (
    !!snapshot &&
    sameText(c.record as Record<string, unknown>, snapshot, ['version'])
  )
}

/** Live items with a queued verdict, plus items whose author asked again. */
export async function listToVerify(db: Firestore): Promise<Candidate[]> {
  const wanted = new Map<string, { kind: ReviewKind; id: string }>()
  const add = (kind: unknown, id: unknown) => {
    if (KINDS.includes(kind as ReviewKind) && typeof id === 'string')
      wanted.set(requestKey(kind as string, id), {
        kind: kind as ReviewKind,
        id,
      })
  }
  const queued = await db
    .collection('safety_reviews')
    .where('state', '==', 'queued')
    .limit(100)
    .get()
  queued.forEach((doc) => add(doc.get('kind'), doc.get('item_id')))
  const requests = await db.collection('review_requests').limit(100).get()
  requests.forEach((doc) => add(doc.get('kind'), doc.get('item_id')))

  const out: Candidate[] = []
  let pulled: ReadonlySet<string> | undefined
  for (const { kind, id } of wanted.values()) {
    const item = await db.doc(`${COLLECTIONS[kind]}/${id}`).get()
    const data = item.data()
    if (
      !data ||
      data.visibility !== 'public' ||
      data.review_status !== 'approved'
    ) {
      // A request on a removed item waits for a person on the Removed tab.
      if (data && (pulled ??= await pulledKeys(db)).has(`${kind}:${id}`))
        continue
      // Not live (private, hidden or gone): nothing to verify, drop any request.
      await db.doc(`review_requests/${requestKey(kind, id)}`).delete()
      continue
    }
    out.push({
      kind,
      id,
      edit: false,
      record: data as ReviewRecord & { owner_uid?: string },
      waitingSince: String(data.stats?.updated_at ?? ''),
    })
  }
  return out
}

const VERIFICATION = 'moderation_state/verification'
const RECHECK = 'moderation_state/unread_recheck'

/** Splits `skill_pdf-forms`. Null for anything that is not an item key. */
function parseKey(key: string): { kind: ReviewKind; id: string } | null {
  const at = key.indexOf('_')
  const kind = key.slice(0, at) as ReviewKind
  return KINDS.includes(kind) ? { kind, id: key.slice(at + 1) } : null
}

/**
 * Items that were called Verified without a model reading them: the starter
 * items and administrators' items, from before everyone got the same check.
 * They are collected once, then handed out one per run, so the free quota
 * stays open for new items. The badge stays until there is an answer.
 */
export async function listToRecheck(db: Firestore): Promise<Candidate[]> {
  const ref = db.doc(RECHECK)
  const list = await ref.get()
  let keys: string[]
  if (list.exists) keys = (list.get('keys') as string[] | undefined) ?? []
  else {
    keys = []
    for (const key of (await readVerification(db)).verified) {
      const review = await db.doc(`safety_reviews/${key}`).get()
      if (!review.get('model')) keys.push(key)
    }
    await ref.set({ keys, started_at: new Date().toISOString() })
  }
  for (const key of keys) {
    const at = parseKey(key)
    const verdict = await db.doc(`safety_reviews/${key}`).get()
    const unread =
      !verdict.exists ||
      (verdict.get('state') === 'approved' && !verdict.get('model'))
    // The normal queue has it, or already gave it a verdict of its own.
    if (!at || !unread) {
      await ref.update({ keys: FieldValue.arrayRemove(key) })
      continue
    }
    const data = (await db.doc(`${COLLECTIONS[at.kind]}/${at.id}`).get()).data()
    const inSource = data?.owner_uid === SEED_OWNER
    if (
      data?.visibility === 'public' &&
      data.review_status === 'approved' &&
      !inSource
    )
      return [
        {
          ...at,
          edit: false,
          record: data as ReviewRecord & { owner_uid?: string },
          waitingSince: '',
          recheck: true,
        },
      ]
    // Hidden, private or deleted: drop the badge and the unread verdict, so it
    // cannot come back Verified without being read. When it is public again,
    // publishing it or the export puts it in the queue.
    if (!inSource) {
      await recordVerdict(db, key, 'queued')
      if (verdict.exists) await verdict.ref.delete()
    }
    await ref.update({ keys: FieldValue.arrayRemove(key) })
  }
  return []
}

export async function finishRecheck(
  db: Firestore,
  c: Pick<Candidate, 'kind' | 'id'>,
) {
  await db
    .doc(RECHECK)
    .update({ keys: FieldValue.arrayRemove(requestKey(c.kind, c.id)) })
}

/**
 * Keeps one small list of Verified and Unverified items, so the catalog build
 * reads one document instead of every verdict. Pending items are in neither.
 */
export async function recordVerdict(
  db: Firestore,
  key: string,
  state: string,
  hash?: string,
) {
  const add = (on: boolean) =>
    on ? FieldValue.arrayUnion(key) : FieldValue.arrayRemove(key)
  const verified = state === 'approved'
  await db.doc(VERIFICATION).set(
    {
      verified: add(verified),
      unverified: add(state === 'rejected' || state === 'unsure'),
      // The fingerprint of the exact text this verdict covers. Kept only while
      // the item is Verified.
      hashes: {
        [key]: verified && hash ? hash : FieldValue.delete(),
      },
    },
    { merge: true },
  )
}

export async function readVerification(db: Firestore) {
  const data = (await db.doc(VERIFICATION).get()).data() ?? {}
  const list = (value: unknown) =>
    Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []
  return {
    verified: list(data.verified) as string[],
    unverified: list(data.unverified) as string[],
    hashes: Object.fromEntries(
      Object.entries(
        (data.hashes && typeof data.hashes === 'object'
          ? data.hashes
          : {}) as Record<string, unknown>,
      ).filter(([, value]) => typeof value === 'string'),
    ) as Record<string, string>,
  }
}

/**
 * Older Verified items have no stored fingerprint. Each one's verdict document
 * already holds the fingerprint of the text it read, so copy it over. Items
 * with no such document stay as they are and are counted by the export.
 */
export async function fillMissingHashes(db: Firestore): Promise<number> {
  // Once only. Without the marker, an item that has no verdict document would
  // be read again on every run.
  const marker = db.doc('moderation_state/hash_backfill')
  if ((await marker.get()).exists) return 0
  const { verified, hashes } = await readVerification(db)
  let filled = 0
  for (const key of verified) {
    if (hashes[key]) continue
    const hash = (await db.doc(`safety_reviews/${key}`).get()).get(
      'content_hash',
    )
    if (typeof hash !== 'string' || !hash) continue
    await db.doc(VERIFICATION).set({ hashes: { [key]: hash } }, { merge: true })
    filled += 1
  }
  await marker.set({ done_at: new Date().toISOString(), filled })
  return filled
}

/**
 * Puts a Verified item whose published text changed back in the queue: no
 * longer Verified, and read again by the next run. Used by the export.
 */
export async function requeueStale(
  db: Firestore,
  key: string,
  kind: ReviewKind,
  id: string,
  hash: string,
) {
  // Merge, so the owner and other fields of the old verdict stay (account
  // deletion finds verdicts by owner).
  await db.doc(`safety_reviews/${key}`).set(
    {
      kind,
      item_id: id,
      edit: false,
      content_hash: hash,
      linter_version: 'requeue',
      state: 'queued',
      reasons: [],
      model: null,
      reviewed_at: new Date().toISOString(),
    },
    { merge: true },
  )
  await recordVerdict(db, key, 'queued')
}

/** Queues live items that have no verdict document yet (key and text hash). */
export async function queueUnreviewed(
  db: Firestore,
  items: readonly (readonly [string, string])[],
) {
  for (const [key, hash] of items) {
    const at = parseKey(key)
    if (!at || (await db.doc(`safety_reviews/${key}`).get()).exists) continue
    await requeueStale(db, key, at.kind, at.id, hash)
  }
}

export async function finishRequest(db: Firestore, c: Candidate) {
  await db.doc(`review_requests/${requestKey(c.kind, c.id)}`).delete()
}

/**
 * Items that went live before this flow have no verdict. Queue them once, so
 * they get checked like everything else. A marker makes this run only once.
 */
export async function backfillQueued(db: Firestore): Promise<number> {
  const marker = db.doc('moderation_state/review_backfill')
  if ((await marker.get()).exists) return 0
  let queued = 0
  for (const kind of KINDS) {
    const live = await db
      .collection(COLLECTIONS[kind])
      .where('visibility', '==', 'public')
      .where('review_status', '==', 'approved')
      .get()
    for (const doc of live.docs) {
      const data = doc.data() as ReviewRecord & { owner_uid?: string }
      // Samples still kept in the source are reviewed as code.
      if (!data.owner_uid || data.owner_uid === SEED_OWNER) continue
      const key = requestKey(kind, doc.id)
      if ((await db.doc(`safety_reviews/${key}`).get()).exists) continue
      await db.doc(`safety_reviews/${key}`).set({
        kind,
        item_id: doc.id,
        owner_uid: data.owner_uid,
        edit: false,
        content_hash: contentHash(reviewText(kind, data)),
        linter_version: 'backfill',
        state: 'queued',
        reasons: [],
        model: null,
        reviewed_at: new Date().toISOString(),
      })
      queued += 1
    }
  }
  // Fill the Verified and Unverified list from verdicts that already exist.
  const verified = new Set<string>()
  const unverified = new Set<string>()
  const verdicts = await db.collection('safety_reviews').get()
  verdicts.forEach((doc) => {
    const state = doc.get('state')
    if (doc.id.startsWith('stack_')) return
    if (state === 'approved') verified.add(doc.id)
    else if (state === 'rejected' || state === 'unsure') unverified.add(doc.id)
  })
  await db.doc(VERIFICATION).set({
    verified: [...verified],
    unverified: [...unverified],
  })
  await marker.set({ done_at: new Date().toISOString(), queued })
  return queued
}
