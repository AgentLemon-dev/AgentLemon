import { useEffect, useState } from 'react'
import { agentRepository } from '@/lib/agentRepository'
import { builtAt, loadLiveDelta } from '@/lib/liveCatalog'
import { loadPulled } from '@/lib/pulledList'
import { catalogIsNewer, liveKeys } from '@/lib/pulledState'
import type { CopyKey, SavedCopy } from '@/lib/savedCopies'
import {
  findPulledNotices,
  loadDismissedPulled,
  PULLED_ADVICE,
  PULLED_NOTICE_TEXT,
  saveDismissedPulled,
  type PulledNotice,
} from '@/lib/pulledNotices'
import { skillRepository } from '@/lib/skillRepository'
import { Link } from '@/router/Router'
import { copyExists } from './CopyUpdates'

interface Found {
  notices: (PulledNotice & { at: string })[]
  /** Everything on the list. */
  keys: ReadonlySet<string>
  /** Listed items that are still down. */
  gone: ReadonlySet<string>
}

async function find(
  uid: string,
  pinned: ReadonlySet<string>,
): Promise<Found | null> {
  const pulled = await loadPulled()
  // Forget dismissals of released items even when the list is now empty. An
  // undated list means the read failed, which releases nothing.
  if (pulled.updatedAt) loadDismissedPulled(uid, pulled.keys)
  if (pulled.keys.size === 0)
    return { notices: [], keys: pulled.keys, gone: pulled.keys }
  // Each source stands alone: one failed read must not hide the others.
  const [liked, copies, skills, agents] = await Promise.all([
    import('@/services/profileSaves')
      .then((api) => api.getProfileSaves(uid))
      .then((saves) => saves?.items ?? [])
      .catch(() => []),
    import('@/services/savedCopiesStore')
      .then(async (api) => (await api.savedCopiesStore()).load())
      .then(async (doc) => {
        const held = (
          Object.entries(doc.copies) as [CopyKey, SavedCopy][]
        ).filter(([, copy]) => pulled.keys.has(copy.source))
        // A record can outlive the copy the person has since deleted.
        const exists = await Promise.all(held.map(([key]) => copyExists(key)))
        return held.filter((_, index) => exists[index]).map(([, copy]) => copy)
      })
      .catch(() => []),
    skillRepository
      .listSkills()
      .then((r) => r.skills)
      .catch(() => []),
    agentRepository.listAgents().catch(() => []),
  ])
  const back = new Set(liveKeys(await loadLiveDelta(), pulled.updatedAt))
  // A rebuild since the list changed: whatever is in the catalog is public.
  if (catalogIsNewer(builtAt(), pulled.updatedAt)) {
    const { publicCouncils } = await import('@/services/councilPublic')
    const councils = await publicCouncils.list().catch(() => [])
    for (const s of skills) back.add(`skill:${s.id}`)
    for (const a of agents) back.add(`agent:${a.id}`)
    for (const c of councils) back.add(`council:${c.id}`)
  }
  const names = new Map<string, string>([
    ...skills.map((s) => [`skill:${s.id}`, s.name] as const),
    ...agents.map((a) => [`agent:${a.id}`, a.name] as const),
  ])
  return {
    keys: pulled.keys,
    gone: new Set([...pulled.keys].filter((key) => !back.has(key))),
    notices: findPulledNotices(
      pulled.keys,
      { liked, pinned, copies, back },
      names,
      loadDismissedPulled(uid, pulled.keys),
    ).map((notice) => ({ ...notice, at: pulled.updatedAt })),
  }
}

/** Removed-as-harmful notices for the bell. `pinned` is null until pins load. */
export function usePulledNotices(
  uid: string,
  pinned: ReadonlySet<string> | null,
) {
  const [found, setFound] = useState<Found>({
    notices: [],
    keys: new Set(),
    gone: new Set(),
  })
  useEffect(() => {
    if (!pinned) return
    let active = true
    void find(uid, pinned)
      .then((next) => active && next && setFound(next))
      .catch(() => {})
    return () => {
      active = false
    }
  }, [uid, pinned])
  function dismiss(notice: PulledNotice) {
    const seen = loadDismissedPulled(uid, found.keys)
    seen.add(notice.key)
    saveDismissedPulled(uid, seen)
    setFound((current) => ({
      ...current,
      notices: current.notices.filter((entry) => entry.key !== notice.key),
    }))
  }
  return {
    notices: found.notices,
    keys: found.keys,
    gone: found.gone,
    dismiss,
  }
}

export function PulledNoticeRow({
  notice,
  onDismiss,
  onNavigate,
}: {
  notice: PulledNotice
  onDismiss: (notice: PulledNotice) => void
  onNavigate: () => void
}) {
  return (
    <li className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0 max-md:rounded-2xl max-md:border-0 max-md:bg-surface">
      <p className="[overflow-wrap:anywhere]">
        <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-danger-text">
          removed {notice.kind}
        </span>
        <span className="font-semibold">{notice.name}</span>
      </p>
      <p className="text-sm text-fg-muted">
        {PULLED_NOTICE_TEXT[notice.how]} {PULLED_ADVICE}
      </p>
      <div className="flex flex-wrap gap-2">
        {notice.how === 'copy' && (
          <Link
            to="/me"
            onClick={onNavigate}
            className="inline-flex h-9 items-center whitespace-nowrap rounded-full bg-accent px-3.5 text-[13px] font-semibold text-accent-ink"
          >
            Open My items
          </Link>
        )}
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
