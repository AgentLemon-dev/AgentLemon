import { useEffect, useState } from 'react'
import type { ItemKind, Verification } from './verification'

export interface OwnReview {
  /** Verdict state of the item's current text, from the author's own record. */
  state: string | null
  reasons: { quote: string; why: string; fix: string }[]
}

/**
 * The author's own verdict record for one item, read live so they see the
 * result as soon as the review finishes (the public badge follows the next
 * catalog build). Only reads when `enabled`.
 */
export function useOwnReview(kind: ItemKind, id: string, enabled: boolean) {
  const [review, setReview] = useState<OwnReview | null>(null)
  useEffect(() => {
    if (!enabled) return
    let active = true
    Promise.all([import('@/lib/firebase'), import('firebase/firestore')])
      .then(async ([{ getFirebaseServices }, { doc, getDoc }]) => {
        const { db } = getFirebaseServices()
        const snap = await getDoc(
          doc(db, 'safety_reviews', `${kind}_${id}`),
        ).catch(() => null)
        const data = snap?.exists() ? snap.data() : null
        if (active)
          setReview({
            state: typeof data?.state === 'string' ? data.state : null,
            reasons: Array.isArray(data?.reasons) ? data.reasons : [],
          })
      })
      .catch(() => active && setReview({ state: null, reasons: [] }))
    return () => {
      active = false
    }
  }, [enabled, kind, id])
  return review
}

/** Verified, Unverified or Pending verification for a live item. */
export function ownVerification(review: OwnReview | null): Verification | null {
  if (!review) return null
  if (review.state === 'approved') return 'verified'
  if (review.state === 'rejected' || review.state === 'unsure')
    return 'unverified'
  return 'pending'
}

/** Ask for another automatic review of an Unverified item. */
export async function requestReview(
  kind: ItemKind,
  id: string,
  uid: string,
): Promise<'sent' | 'already'> {
  const [{ getFirebaseServices }, { doc, setDoc }] = await Promise.all([
    import('@/lib/firebase'),
    import('firebase/firestore'),
  ])
  const { db } = getFirebaseServices()
  try {
    await setDoc(doc(db, 'review_requests', `${kind}_${id}`), {
      kind,
      item_id: id,
      owner_uid: uid,
      requested_at: new Date().toISOString(),
    })
    return 'sent'
  } catch {
    // One request per item at a time; a second create is refused.
    return 'already'
  }
}
