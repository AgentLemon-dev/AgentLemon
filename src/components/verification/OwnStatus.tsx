import { StatusText } from '@/components/studio/parts'
import { ownVerification, useOwnReview } from '@/lib/ownReview'
import type { ItemKind } from '@/lib/verification'
import { VerificationBadge } from './VerificationBadge'

/**
 * What the author sees beside their own item. A live public item shows its
 * verification badge. Not live yet, or taken down, keeps the plain words.
 */
export function OwnStatus({
  kind,
  id,
  visibility,
  status,
}: {
  kind: ItemKind
  id: string
  visibility: string
  status: string
}) {
  const live = visibility === 'public' && status === 'approved'
  const review = useOwnReview(kind, id, live)
  if (visibility !== 'public') return <StatusText>No review needed</StatusText>
  if (status === 'rejected')
    return <StatusText tone="rose">Not approved</StatusText>
  if (!live) return <StatusText tone="amber">Under review</StatusText>
  const state = ownVerification(review)
  if (!state) return <StatusText tone="teal">Published</StatusText>
  return <VerificationBadge kind={kind} id={id} state={state} />
}
