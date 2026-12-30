import { useEffect, useState } from 'react'
import {
  findReviewNotices,
  loadDismissed,
  REVIEW_NOTICE_DAYS,
  saveDismissed,
  type ReviewedItem,
  type ReviewNotice,
} from '@/lib/reviewNotices'
import { Link } from '@/router/Router'

/** The user's own skills and agents with their review outcome (first 20 of each). */
async function ownItems(): Promise<ReviewedItem[]> {
  // Each list stands alone, so one failing read does not hide the other.
  const [skills, agents] = await Promise.allSettled([
    import('@/services/skills').then((module) => module.listMySkills()),
    import('@/services/agents').then((module) => module.listMyAgents()),
  ])
  return [
    ...(skills.status === 'fulfilled' ? skills.value.items : []).map(
      (skill) => ({
        kind: 'skill' as const,
        id: skill.id,
        name: skill.name,
        version: skill.version,
        visibility: skill.visibility,
        review_status: skill.review_status,
        updated_at: skill.stats.updated_at,
      }),
    ),
    ...(agents.status === 'fulfilled' ? agents.value.items : []).map(
      (agent) => ({
        kind: 'agent' as const,
        id: agent.id,
        name: agent.name,
        version: agent.version,
        visibility: agent.visibility,
        review_status: agent.review_status,
        updated_at: agent.stats.updated_at,
      }),
    ),
  ]
}

/**
 * Verdicts for items saved in the notice window, one read each from the
 * author's own `safety_reviews` record. Old items are not read, so the bell
 * costs a handful of reads, not one per item.
 */
async function withVerdicts(items: ReviewedItem[]): Promise<ReviewedItem[]> {
  const cutoff = Date.now() - REVIEW_NOTICE_DAYS * 86_400_000
  const recent = items.filter(
    (item) =>
      item.visibility !== 'private' &&
      item.review_status === 'approved' &&
      Date.parse(item.updated_at) > cutoff,
  )
  if (recent.length === 0) return items
  const [{ getFirebaseServices }, { doc, getDoc }] = await Promise.all([
    import('@/lib/firebase'),
    import('firebase/firestore'),
  ])
  const { db } = getFirebaseServices()
  const verdicts = new Map<string, ReviewedItem['verdict']>()
  await Promise.all(
    recent.map(async (item) => {
      const snap = await getDoc(
        doc(db, 'safety_reviews', `${item.kind}_${item.id}`),
      ).catch(() => null)
      const state: unknown = snap?.exists() ? snap.get('state') : null
      verdicts.set(
        `${item.kind}:${item.id}`,
        state === 'approved'
          ? 'verified'
          : state === 'rejected' || state === 'unsure'
            ? 'unverified'
            : null,
      )
    }),
  )
  return items.map((item) => ({
    ...item,
    verdict: verdicts.get(`${item.kind}:${item.id}`) ?? null,
  }))
}

/** Review outcomes of the user's own items, for the update bell. */
export function useReviewNotices(uid: string, epoch = 0) {
  const [notices, setNotices] = useState<ReviewNotice[]>([])
  // A failure here never hides the other bell content.
  useEffect(() => {
    let active = true
    void ownItems()
      .then(withVerdicts)
      .then((items) => {
        if (active)
          setNotices(findReviewNotices(items, loadDismissed(uid), new Date()))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [uid, epoch])
  function dismiss(notice: ReviewNotice) {
    const seen = loadDismissed(uid)
    seen.add(notice.key)
    saveDismissed(uid, seen)
    setNotices((list) => list.filter((entry) => entry.key !== notice.key))
  }
  return { notices, dismiss }
}

const NOTICE_TEXT: Record<
  ReviewNotice['outcome'],
  (version: string) => string
> = {
  published: (v) => `v${v} is public and shows Pending verification.`,
  verified: (v) => `v${v} passed review and is now Verified.`,
  unverified: (v) =>
    `v${v} did not pass review and shows Unverified. Open My items to fix it and ask for another review.`,
  rejected: (v) => `v${v} was taken down. Open it to see why.`,
}

export function ReviewNoticeRow({
  notice,
  onDismiss,
  onNavigate,
}: {
  notice: ReviewNotice
  onDismiss: (notice: ReviewNotice) => void
  onNavigate: () => void
}) {
  return (
    <li className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0 max-md:rounded-2xl max-md:border-0 max-md:bg-surface">
      <p className="[overflow-wrap:anywhere]">
        <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
          {notice.kind}
        </span>
        <span className="font-semibold">{notice.name}</span>
      </p>
      <p className="text-sm text-fg-muted">
        {NOTICE_TEXT[notice.outcome](notice.version)}
      </p>
      <div className="flex flex-wrap gap-2">
        <Link
          to={
            notice.outcome === 'unverified'
              ? '/me'
              : notice.kind === 'skill'
                ? `/skills/${notice.id}`
                : `/agents/${notice.id}`
          }
          onClick={onNavigate}
          className="inline-flex h-9 items-center whitespace-nowrap rounded-full bg-accent px-3.5 text-[13px] font-semibold text-accent-ink"
        >
          {notice.outcome === 'unverified' ? 'Open My items' : 'View item'}
        </Link>
        <button
          type="button"
          onClick={() => onDismiss(notice)}
          className="inline-flex h-9 items-center whitespace-nowrap rounded-full bg-surface-2 px-3.5 text-[13px] font-semibold"
        >
          Dismiss
        </button>
      </div>
    </li>
  )
}
