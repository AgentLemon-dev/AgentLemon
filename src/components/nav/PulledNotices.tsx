import { useEffect, useState } from 'react'
import { agentRepository } from '@/lib/agentRepository'
import { loadPulled } from '@/lib/pulledList'
import type { CopyKey, SavedCopy } from '@/lib/savedCopies'
import {
  dismissRestoredPulled,
  findPulledNotices,
  listRestoredPulled,
  loadDismissedPulled,
  loadPulledHistory,
  PULLED_ADVICE,
  PULLED_NOTICE_TEXT,
  reconcilePulledHistory,
  savePulledHistory,
  saveDismissedPulled,
  type PulledNotice,
  type RestoredPulledNotice,
} from '@/lib/pulledNotices'
import { skillRepository } from '@/lib/skillRepository'
import { Link } from '@/router/Router'
import { copyExists } from './CopyUpdates'

interface Found {
  notices: (PulledNotice & { at: string })[]
  restored: RestoredPulledNotice[]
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
  // A failed check changes nothing, so warnings already shown stay up.
  if (!pulled.readOk) return null
  const history = loadPulledHistory(uid)
  const dismissed = loadDismissedPulled(uid, pulled.keys)
  const released = Object.entries(history).filter(
    ([key, entry]) => entry.state === 'removed' && !pulled.keys.has(key),
  )
  const restored = Object.entries(history).filter(
    ([, entry]) => entry.state === 'restored' && !entry.dismissed,
  )
  if (pulled.keys.size === 0 && released.length === 0 && restored.length === 0)
    return { notices: [], restored: [], keys: pulled.keys, gone: pulled.gone }

  const related = new Set([
    ...pulled.keys,
    ...released.map(([key]) => key),
    ...restored.map(([key]) => key),
  ])
  let copiesReadable = true
  // Each source stands alone: one failed read must not hide the others.
  const [liked, savedCopyEntries, skills, agents] = await Promise.all([
    pulled.keys.size
      ? import('@/services/profileSaves')
          .then((api) => api.getProfileSaves(uid))
          .then((saves) => saves?.items ?? [])
          .catch(() => [])
      : Promise.resolve([]),
    related.size
      ? import('@/services/savedCopiesStore')
          .then(async (api) => (await api.savedCopiesStore()).load())
          .then(
            (doc) =>
              Object.entries(doc.copies).filter(([, copy]) =>
                related.has(copy.source),
              ) as [CopyKey, SavedCopy][],
          )
          .catch(() => {
            copiesReadable = false
            return []
          })
      : Promise.resolve([]),
    pulled.keys.size
      ? skillRepository
          .listSkills()
          .then((r) => r.skills)
          .catch(() => [])
      : Promise.resolve([]),
    pulled.keys.size
      ? agentRepository.listAgents().catch(() => [])
      : Promise.resolve([]),
  ])
  // A record can outlive the copy the person has since deleted.
  const existingCopies = (
    await Promise.all(
      savedCopyEntries.map(async ([key, copy]) =>
        (await copyExists(key)) ? copy : null,
      ),
    )
  ).filter((copy): copy is SavedCopy => copy !== null)
  const copies = existingCopies
  const names = new Map<string, string>([
    ...skills.map((s) => [`skill:${s.id}`, s.name] as const),
    ...agents.map((a) => [`agent:${a.id}`, a.name] as const),
  ])
  const back = new Set([...pulled.keys].filter((key) => !pulled.gone.has(key)))
  const held = { liked, pinned, copies, back }
  const warnings = findPulledNotices(pulled.keys, held, names, new Set())
  const restorations = new Map<string, 'copy' | 'use' | null>()
  const copiedSources = new Set<string>(copies.map((copy) => copy.source))
  const checkPublic = async (key: string): Promise<boolean | null> => {
    const match = /^(agent|skill|council):(.+)$/.exec(key)
    if (!match) return false
    try {
      const [{ getFirebaseServices }, { doc, getDocFromServer }] =
        await Promise.all([
          import('@/lib/firebase'),
          import('firebase/firestore'),
        ])
      const { db, auth } = getFirebaseServices()
      await auth.authStateReady()
      const snapshot = await getDocFromServer(doc(db, `${match[1]}s`, match[2]))
      const item = snapshot.data()
      return (
        snapshot.exists() &&
        item?.visibility === 'public' &&
        item.review_status === 'approved'
      )
    } catch {
      return null
    }
  }
  const toCheck = [
    ...(copiesReadable ? released.map(([key]) => key) : []),
    ...restored
      .filter(([, entry]) => entry.restoredHow === 'use')
      .map(([key]) => key),
  ].filter(
    (key) => restored.some(([old]) => old === key) || !copiedSources.has(key),
  )
  const publicResults = await Promise.all(
    [...new Set(toCheck)].map(
      async (key) => [key, await checkPublic(key)] as const,
    ),
  )
  const publicByKey = new Map(publicResults)
  for (const [key] of released) {
    if (!copiesReadable) continue
    if (copiedSources.has(key)) restorations.set(key, 'copy')
    else if (publicByKey.get(key) === true) restorations.set(key, 'use')
    else if (publicByKey.has(key)) restorations.set(key, null)
    if (publicByKey.get(key) === null) restorations.delete(key)
  }
  // Read again: a notice may have been dismissed while the reads above ran.
  const latest = loadPulledHistory(uid)
  const nextHistory = reconcilePulledHistory(
    latest,
    pulled.keys,
    warnings,
    restorations,
    pulled.updatedAt || new Date().toISOString(),
    pulled.readOk,
  )
  const saved =
    JSON.stringify(nextHistory) === JSON.stringify(latest) ||
    savePulledHistory(uid, nextHistory)
  const eligibleRestores = new Set<string>()
  for (const [key, result] of publicResults)
    if (result === true) eligibleRestores.add(key)
  for (const key of released.map(([key]) => key))
    if (copiedSources.has(key)) eligibleRestores.add(key)
  for (const [key, entry] of restored) {
    if (entry.restoredHow === 'copy' && copiedSources.has(key))
      eligibleRestores.add(key)
    if (entry.restoredHow === 'use' && publicByKey.get(key) === true)
      eligibleRestores.add(key)
  }
  return {
    keys: pulled.keys,
    gone: pulled.gone,
    notices: findPulledNotices(pulled.keys, held, names, dismissed).map(
      (notice) => ({ ...notice, at: pulled.updatedAt }),
    ),
    restored: listRestoredPulled(nextHistory).filter(
      (notice) =>
        eligibleRestores.has(notice.key) &&
        (saved || history[notice.key]?.state === 'restored'),
    ),
  }
}

/** Removed-as-harmful notices for the bell. `pinned` is null until pins load. */
export function usePulledNotices(
  uid: string,
  pinned: ReadonlySet<string> | null,
  epoch = 0,
) {
  const [found, setFound] = useState<Found>({
    notices: [],
    restored: [],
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
  }, [uid, pinned, epoch])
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
    restored: found.restored,
    keys: found.keys,
    gone: found.gone,
    dismiss,
    dismissRestored: (notice: RestoredPulledNotice) => {
      dismissRestoredPulled(uid, notice.key)
      setFound((current) => ({
        ...current,
        restored: current.restored.filter((entry) => entry.key !== notice.key),
      }))
    },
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

export function RestoredPulledNoticeRow({
  notice,
  onDismiss,
  onNavigate,
}: {
  notice: RestoredPulledNotice
  onDismiss: (notice: RestoredPulledNotice) => void
  onNavigate: () => void
}) {
  return (
    <li className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0 max-md:rounded-2xl max-md:border-0 max-md:bg-surface">
      <p className="[overflow-wrap:anywhere]">
        <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
          restored
        </span>
        <span className="font-semibold">{notice.name}</span>
      </p>
      <p className="text-sm text-fg-muted">
        {notice.how === 'copy'
          ? 'This was restored. Your saved copy is unlocked.'
          : 'This was restored. You can use it again.'}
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
