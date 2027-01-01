import { useEffect, useState } from 'react'
import { removalTimeLeft } from '@/lib/legal'
import { Link } from '@/router/Router'

export interface RemovalNotice {
  id: string
  createdAt: string
}

/**
 * Admins only: open intimate image reports. They have 48 hours, so the bell
 * shows them first and they stay until someone marks them done.
 */
export function useRemovalNotices(uid: string, epoch: number): RemovalNotice[] {
  const [notices, setNotices] = useState<RemovalNotice[]>([])
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const { checkSessionAdmin, isCurrentUserAdmin } =
          await import('@/services/agents')
        const isAdmin = await (epoch === 0
          ? checkSessionAdmin(uid)
          : isCurrentUserAdmin())
        if (!active || !isAdmin) return
        const { listOpenRemovalRequests } =
          await import('@/services/contentReports')
        const found = await listOpenRemovalRequests()
        if (active) setNotices(found)
      } catch {
        /* checked again on the next look */
      }
    })()
    return () => {
      active = false
    }
  }, [uid, epoch])
  return notices
}

export function RemovalNoticeRow({
  notice,
  onNavigate,
}: {
  notice: RemovalNotice
  onNavigate: () => void
}) {
  return (
    <li className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0 max-md:rounded-2xl max-md:border-0 max-md:bg-surface">
      <p className="font-semibold text-danger-text">
        Urgent removal request · {removalTimeLeft(notice.createdAt, Date.now())}
      </p>
      <p className="text-sm text-fg-muted">An intimate image was reported.</p>
      <Link
        to="/admin/content-reports"
        onClick={onNavigate}
        className="inline-flex h-9 items-center whitespace-nowrap rounded-full bg-accent px-3.5 text-[13px] font-semibold text-accent-ink"
      >
        Open reports
      </Link>
    </li>
  )
}
