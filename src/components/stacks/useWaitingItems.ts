import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { formatRemovalNotice, waitingItemLabel } from '@/lib/copyStack'
import {
  addWaitingItem,
  claimWaitingItem,
  hideWorkItems,
  markWaitingSeenPublic,
  moveToCategory,
  UNSORTED,
  waitingItems,
  workStacks,
  type WaitingWorkItem,
  type WorkCategoriesDoc,
  type WorkItemKey,
} from '@/lib/workCategories'
import { makePrivateCopies } from './makeCopies'

export interface WaitingDisplayItem extends WaitingWorkItem {
  name: string
  hasLiveName: boolean
}

export function useWaitingItems(
  doc: WorkCategoriesDoc | null,
  applyDoc: (doc: WorkCategoriesDoc) => void,
  refreshItems: (quiet: boolean) => Promise<void>,
) {
  const { user } = useAuth()
  const [liveNames, setLiveNames] = useState<ReadonlyMap<WorkItemKey, string>>(
    () => new Map(),
  )
  const [notices, setNotices] = useState<string[]>([])
  const settling = useRef(false)
  const settledFor = useRef('')

  const rawWaiting = useMemo(() => (doc ? waitingItems(doc) : []), [doc])
  const signature = useMemo(
    () =>
      rawWaiting
        .map((w) => `${w.markerKey}:${w.category}`)
        .sort()
        .join('|'),
    [rawWaiting],
  )

  useEffect(() => {
    if (!doc || !user || rawWaiting.length === 0) return
    if (settling.current || settledFor.current === signature) return
    settling.current = true
    settledFor.current = signature
    let active = true

    void (async () => {
      try {
        const [
          { workCategoryStore },
          { checkLiveItemStatus, loadLiveCheckContext },
        ] = await Promise.all([
          import('@/services/stackStore'),
          import('@/services/stackCopyStatus'),
        ])
        const [store, context] = await Promise.all([
          workCategoryStore(),
          loadLiveCheckContext(),
        ])

        const checks = await Promise.all(
          rawWaiting.map(async (entry) => ({
            entry,
            checked: await checkLiveItemStatus(entry.kind, entry.id, {
              inStackPending: !entry.seenPublic,
              seenPublicBefore: entry.seenPublic,
              context,
            }),
          })),
        )

        const discoveredNames = new Map<WorkItemKey, string>()
        let latestDoc = doc
        let copiedAny = false

        for (const { entry, checked } of checks) {
          const { result, manifest, council } = checked
          if (
            (result.status === 'pending' || result.status === 'verified') &&
            result.name
          ) {
            discoveredNames.set(entry.key, result.name)
          }

          if (result.status === 'unknown') continue

          if (result.status === 'pending') {
            if (result.seenPublic && !entry.seenPublic) {
              latestDoc = await store.change((current) =>
                markWaitingSeenPublic(current, entry.key, new Date()),
              )
            }
            continue
          }

          if (result.status === 'unverified' || result.status === 'removed') {
            let claimed: WaitingWorkItem | null = null
            latestDoc = await store.change((current) => {
              const res = claimWaitingItem(current, entry.key, new Date())
              claimed = res.claimed
              return res.doc
            })
            if (claimed) {
              const stackName =
                workStacks(latestDoc).find(
                  (c) => c.id === (claimed as WaitingWorkItem).category,
                )?.name ?? 'No stack'
              const msg = formatRemovalNotice({
                kind: entry.kind,
                stackName,
                status: result.status,
                name: result.name,
              })
              if (active)
                setNotices((prev) =>
                  prev.includes(msg) ? prev : [...prev, msg],
                )
            }
            continue
          }

          if (result.status === 'verified') {
            let claimed: WaitingWorkItem | null = null
            latestDoc = await store.change((current) => {
              const res = claimWaitingItem(current, entry.key, new Date())
              claimed = res.claimed
              return res.doc
            })
            if (!claimed) continue
            const target = (claimed as WaitingWorkItem).category
            const wasHidden = (claimed as WaitingWorkItem).hidden
            try {
              const made = await makePrivateCopies(
                user,
                [{ kind: entry.kind, id: entry.id, manifest, council }],
                async (keys) => {
                  latestDoc = await store.change((current) => {
                    if (wasHidden) {
                      return hideWorkItems(
                        current,
                        keys.map((k) => [k as WorkItemKey, UNSORTED] as const),
                        new Date(),
                      )
                    }
                    if (
                      target !== UNSORTED &&
                      workStacks(current).some((c) => c.id === target)
                    ) {
                      return keys.reduce(
                        (acc, k) =>
                          moveToCategory(
                            acc,
                            k as WorkItemKey,
                            target,
                            new Date(),
                          ),
                        current,
                      )
                    }
                    return current
                  })
                },
              )
              if (made.length > 0) copiedAny = true
            } catch {
              latestDoc = await store
                .change((current) =>
                  addWaitingItem(
                    current,
                    entry.key,
                    wasHidden ? UNSORTED : target,
                    true,
                    new Date(),
                  ),
                )
                .catch(() => latestDoc)
            }
          }
        }

        if (active) {
          if (discoveredNames.size > 0) {
            setLiveNames((prev) => {
              const next = new Map(prev)
              for (const [k, v] of discoveredNames) next.set(k, v)
              return next
            })
          }
          if (latestDoc !== doc) applyDoc(latestDoc)
          if (copiedAny) await refreshItems(true)
        }
      } catch {
        // Failed read or offline: leave waiting items untouched.
      } finally {
        settling.current = false
      }
    })()

    return () => {
      active = false
    }
  }, [doc, user, rawWaiting, signature, applyDoc, refreshItems])

  const waiting = useMemo<WaitingDisplayItem[]>(
    () =>
      rawWaiting.map((item) => {
        const liveName = liveNames.get(item.key)
        return {
          ...item,
          name: liveName ?? waitingItemLabel(item.kind),
          hasLiveName: !!liveName,
        }
      }),
    [rawWaiting, liveNames],
  )

  return {
    waiting,
    notices,
    dismissNotice: (index: number) =>
      setNotices((prev) => prev.filter((_, i) => i !== index)),
  }
}
