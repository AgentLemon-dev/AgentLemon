import { useState } from 'react'
import { Link } from '@/router/Router'
import { smallButton } from '@/components/studio/parts'
import { useAuth } from '@/auth/AuthProvider'
import { requestReview, useOwnReview } from '@/lib/ownReview'
import { useRemoved } from '@/lib/pulledList'

/**
 * A small link under an item that opens the review's reasons. The status
 * itself is the badge on the card. Two cases: an item that was not approved
 * (taken down or never published), and a live item that is Unverified, which
 * can ask for another review. Reads only the author's own `safety_reviews`
 * document.
 */
export function ReviewNote({
  kind,
  id,
  visibility,
  status,
  editStatus,
  editTo,
}: {
  kind: 'agent' | 'skill' | 'council'
  id: string
  visibility: string
  status: string
  /** Review status of a pending change to an item that is already live. */
  editStatus?: string
  /** Where the author fixes and resubmits, when the item can be edited. */
  editTo?: string
}) {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [asked, setAsked] = useState<'sent' | 'already' | null>(null)
  const rejected =
    (visibility === 'public' && status === 'rejected') ||
    editStatus === 'rejected'
  const live = visibility === 'public' && status === 'approved'
  const review = useOwnReview(kind, id, rejected || live)
  // Removed as harmful and still down: the author can ask a person to look.
  const removed =
    useRemoved().has(`${kind}:${id}`) && visibility === 'public' && !live
  if (removed)
    return (
      <div className="mt-2 text-sm">
        <p className="text-fg-muted">
          Removed as harmful. If that was a mistake, ask for a review and leave
          the text as it is. An edited version is reviewed like any new one.
        </p>
        {asked ? (
          <p role="status" className="mt-1 text-fg-muted">
            {asked === 'sent'
              ? 'Requested. A reviewer will look at it.'
              : 'Your request could not be sent. You may have asked already, or your email is not confirmed.'}
          </p>
        ) : (
          user && (
            <button
              type="button"
              className={`${smallButton} mt-2 inline-flex`}
              onClick={() => requestReview(kind, id, user.uid).then(setAsked)}
            >
              Ask for a review
            </button>
          )
        )}
      </div>
    )
  const unverified =
    live && (review?.state === 'rejected' || review?.state === 'unsure')
  if (!review || !(rejected || unverified)) return null
  if (rejected && review.reasons.length === 0) return null

  return (
    <div className="mt-2 text-sm">
      <button
        type="button"
        className="font-medium text-danger-text underline underline-offset-2"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open
          ? 'Hide why'
          : rejected
            ? 'Why was it not approved?'
            : 'Why is it unverified?'}
      </button>
      {open && (
        <div className="mt-2 rounded-2xl bg-surface-2 p-3">
          {review.reasons.length === 0 && (
            <p className="text-fg-muted">
              We could not finish checking this automatically.
            </p>
          )}
          <ul className="space-y-2">
            {review.reasons.map((reason, index) => (
              <li key={index}>
                {reason.quote && (
                  <code className="block break-words text-xs text-fg">
                    “{reason.quote}”
                  </code>
                )}
                <p className="mt-1 text-fg-muted">{reason.why}</p>
                {reason.fix && (
                  <p className="mt-1 text-fg-muted">To fix: {reason.fix}</p>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {editTo && (
              <Link to={editTo} className={`${smallButton} inline-flex`}>
                {rejected ? 'Edit and resubmit' : 'Edit this item'}
              </Link>
            )}
            {unverified && user && !asked && (
              <button
                type="button"
                className={`${smallButton} inline-flex`}
                onClick={() => requestReview(kind, id, user.uid).then(setAsked)}
              >
                Ask for another review
              </button>
            )}
            {asked && (
              <span className="text-fg-muted">
                {asked === 'sent'
                  ? 'Requested. We will look again shortly.'
                  : 'You already asked. We will look again shortly.'}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
