// Which live items still need an automatic verdict (docs/SAFETY_REVIEW.md).
// Admin SDK only: it runs inside the scheduled review job. Looking up the few
// items that are queued, instead of reading every live item each run, keeps the
// job well inside the free Firestore read quota.
import type { Firestore } from 'firebase-admin/firestore'
import { contentHash, reviewText } from './aiReview'
import type { ReviewKind, ReviewRecord } from './aiReview'
import type { Candidate } from './safetyReview'

const COLLECTIONS: Record<ReviewKind, string> = {
  agent: 'agents',
  skill: 'skills',
  council: 'councils',
}
const KINDS = Object.keys(COLLECTIONS) as ReviewKind[]
/** The maintainers' own seed items are never screened. */
export const SEED_OWNER = 'agentforge'

export async function isAdminUid(db: Firestore, uid: string) {
  return uid === SEED_OWNER || (await db.doc(`admins/${uid}`).get()).exists
}

export const requestKey = (kind: string, id: string) => `${kind}_${id}`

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
  for (const { kind, id } of wanted.values()) {
    const item = await db.doc(`${COLLECTIONS[kind]}/${id}`).get()
    const data = item.data()
    if (
      !data ||
      data.visibility !== 'public' ||
      data.review_status !== 'approved'
    ) {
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
      if (!data.owner_uid || (await isAdminUid(db, data.owner_uid))) continue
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
  await marker.set({ done_at: new Date().toISOString(), queued })
  return queued
}
