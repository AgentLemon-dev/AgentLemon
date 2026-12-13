import { useEffect, useState } from 'react'
import {
  findReviewNotices,
  loadDismissed,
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

/** Review outcomes of the user's own items, for the update bell. */
export function useReviewNotices(uid: string) {
  const [notices, setNotices] = useState<ReviewNotice[]>([])
  // A failure here never hides the other bell content.
  useEffect(() => {
    let active = true
    void ownItems()
      .then((items) => {
        if (active)
          setNotices(findReviewNotices(items, loadDismissed(uid), new Date()))
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [uid])
  function dismiss(notice: ReviewNotice) {
    const seen = loadDismissed(uid)
    seen.add(notice.key)
    saveDismissed(uid, seen)
    setNotices((list) => list.filter((entry) => entry.key !== notice.key))
  }
  return { notices, dismiss }
}

export function ReviewNoticeList({
  notices,
  onDismiss,
  onNavigate,
}: {
  notices: ReviewNotice[]
  onDismiss: (notice: ReviewNotice) => void
  onNavigate: () => void
}) {
  if (notices.length === 0) return null
  return (
    <ul className="max-md:space-y-2.5 max-md:px-3 max-md:pt-3">
      {notices.map((notice) => (
        <li
          key={notice.key}
          className="space-y-2 border-b border-line px-4 py-3.5 max-md:rounded-2xl max-md:border-0 max-md:bg-surface"
        >
          <p className="[overflow-wrap:anywhere]">
            <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
              {notice.kind}
            </span>
            <span className="font-semibold">{notice.name}</span>
          </p>
          <p className="text-sm text-fg-muted">
            {notice.outcome === 'approved'
              ? `v${notice.version} was approved and is public.`
              : `v${notice.version} was not approved. Open it to see why.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link
              to={
                notice.kind === 'skill'
                  ? `/skills/${notice.id}`
                  : `/agents?agent=${notice.id}`
              }
              onClick={onNavigate}
              className="inline-flex h-9 items-center whitespace-nowrap rounded-full bg-accent px-3.5 text-[13px] font-semibold text-accent-ink"
            >
              View item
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
      ))}
    </ul>
  )
}
