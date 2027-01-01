import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { useAccountPrivacy } from '@/components/profile/useAccountPrivate'
import { useCompanyOff } from '@/lib/companyLimits'
import { loadCatalog } from '@/lib/publicCatalog'
import {
  categoryShare,
  isCategoryShare,
  PUBLIC_STACK_ITEMS_MAX,
  PUBLIC_STACKS_MAX,
  sharedStackId,
  type PublicStack,
} from '@/lib/profileStacks'
import type { CategoryGroup, WorkItemKey } from '@/lib/workCategories'
import { publicCouncils } from '@/services/councilPublic'
import { isCouncil, type LoadedItem } from './useStacks'

export function usePublicStacks(
  groups: readonly CategoryGroup[] | null,
  items: ReadonlyMap<WorkItemKey, LoadedItem>,
  assignments: Readonly<Record<string, string>> | undefined,
  hold: boolean,
  refreshItems: (quiet: boolean) => Promise<void>,
) {
  const { user } = useAuth()
  const uid = user?.uid
  const privacy = useAccountPrivacy()
  const companyOff = useCompanyOff('public')
  const [catalog, setCatalog] = useState<ReadonlySet<string> | null>(null)
  const [published, setPublished] = useState<PublicStack[] | null>(null)
  const [friends, setFriends] = useState<ReadonlySet<string> | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const autoFailed = useRef(false)

  useEffect(() => {
    if (!uid) return
    let active = true
    let stop: (() => void) | undefined
    const failed = () => {
      if (active) setError('Could not load shared stacks.')
    }
    void import('@/services/profileStacks')
      .then(async ({ watchOwnProfileStacks }) => {
        const remove = await watchOwnProfileStacks((stacks) => {
          if (active) setPublished(stacks)
        }, failed)
        if (active) stop = remove
        else remove()
      })
      .catch(failed)
    return () => {
      active = false
      stop?.()
    }
  }, [uid])

  useEffect(() => {
    let active = true
    void Promise.all([loadCatalog(), publicCouncils.list()])
      .then(([catalog, councils]) => {
        if (active)
          setCatalog(
            new Set([
              ...catalog.keys(),
              ...councils.map(({ id }) => `council:${id}`),
            ]),
          )
      })
      .catch(() => {
        if (active) setError('Could not check the public catalog.')
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!uid || privacy !== true) return
    let active = true
    void import('@/services/friendKeys')
      .then((api) => api.loadFriendKeys(uid))
      .then((keys) => {
        if (active) setFriends(keys)
      })
      .catch(() => {
        if (active) setError('Could not check friends-only items.')
      })
    return () => {
      active = false
    }
  }, [uid, privacy])

  const hasShares = !!published?.some(({ id }) => isCategoryShare(id))
  useEffect(() => {
    if (!hasShares || hold) return
    const refresh = () => {
      if (!document.hidden) void refreshItems(true)
    }
    const timer = window.setInterval(refresh, 120_000)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [hasShares, hold, refreshItems])

  const allowed = useCallback(
    (key: WorkItemKey) => {
      const visible = (key: WorkItemKey) => {
        const item = items.get(key)
        if (!item || item.bookmark) return !!catalog?.has(key)
        if (item.visibility === 'friends')
          return privacy === true && !!friends?.has(key)
        return item.visibility === 'public' && item.reviewStatus !== 'rejected'
      }
      const item = items.get(key)
      return (
        !!item &&
        visible(key) &&
        (!isCouncil(item) ||
          item.members.every(({ ref }) => visible(`${ref.kind}:${ref.id}`)))
      )
    },
    [items, catalog, privacy, friends],
  )

  const pending = useMemo(
    () =>
      new Set(
        [...items]
          .filter(
            ([, item]) =>
              item.visibility === 'public' && item.reviewStatus === 'pending',
          )
          .map(([key]) => key),
      ),
    [items],
  )

  const ready =
    !!published &&
    !!catalog &&
    privacy !== null &&
    (privacy !== true || !!friends)

  const change = useCallback(
    async (edit: (latest: PublicStack[]) => PublicStack[]) => {
      if (writing.current)
        throw new Error('A stack update is already in progress.')
      writing.current = true
      setBusy(true)
      try {
        const { changeProfileStacks } = await import('@/services/profileStacks')
        const saved = await changeProfileStacks(edit)
        setPublished(saved)
      } finally {
        writing.current = false
        setBusy(false)
      }
    },
    [],
  )

  useEffect(() => {
    if (!published || writing.current || busy || hold || autoFailed.current)
      return
    if (companyOff && published.length) {
      void change(() => [])
        .then(() => {
          setNotice(
            'Your stacks went back to private because your company switched off public sharing.',
          )
        })
        .catch(() => {
          autoFailed.current = true
          setError('Could not turn off your shared stacks.')
        })
      return
    }
    const legacy = published.filter(({ id }) => !isCategoryShare(id))
    if (legacy.length) {
      void change((latest) => latest.filter(({ id }) => isCategoryShare(id)))
        .then(() => {
          setNotice(
            'Your old AI shares were turned off. You can share a stack from the Board.',
          )
        })
        .catch(() => {
          autoFailed.current = true
          setError('Could not turn off your old AI shares.')
        })
      return
    }
    if (!ready || !groups || companyOff) return
    const changes = new Map<
      string,
      { before: PublicStack; after?: PublicStack }
    >()
    const dropped: string[] = []
    for (const before of published) {
      const group = groups.find(({ id }) => sharedStackId(id) === before.id)
      const unavailable =
        group?.keys.find((key) => !allowed(key)) ??
        before.items.find(
          (key) =>
            assignments?.[key] === group?.id && !items.has(key as WorkItemKey),
        )
      if (!group || unavailable || group.keys.length > PUBLIC_STACK_ITEMS_MAX) {
        changes.set(before.id, { before })
        if (group) {
          const item = unavailable && items.get(unavailable as WorkItemKey)
          const reason =
            item && item.reviewStatus === 'rejected'
              ? `${item.name} was turned down in review`
              : unavailable
                ? `${(item && item.name) || unavailable.split(':').slice(1).join(':')} is no longer public`
                : 'it has more than 100 items'
          dropped.push(`${before.name} went back to private because ${reason}.`)
        }
        continue
      }
      const after = categoryShare(group, group.keys, pending)
      if (JSON.stringify(after) !== JSON.stringify(before))
        changes.set(before.id, { before, after })
    }
    if (!changes.size) return
    void change((latest) =>
      latest.flatMap((entry) => {
        const update = changes.get(entry.id)
        if (!update || JSON.stringify(update.before) !== JSON.stringify(entry))
          return [entry]
        return update.after ? [update.after] : []
      }),
    )
      .then(() => {
        if (dropped.length) setNotice(dropped.join(' '))
      })
      .catch(() => {
        autoFailed.current = true
        setError('Could not update your shared stacks.')
      })
  }, [
    published,
    groups,
    ready,
    hold,
    busy,
    allowed,
    pending,
    assignments,
    items,
    change,
    companyOff,
  ])

  const isPublic = (id: string) =>
    !!published?.some((stack) => stack.id === sharedStackId(id))

  function checkCanShare(id: string, count: number) {
    if (!ready) throw new Error('Wait for sharing to finish loading.')
    if (companyOff) throw new Error('Your company switched off public sharing.')
    if (count > PUBLIC_STACK_ITEMS_MAX)
      throw new Error('A shared stack can hold up to 100 items.')
    if (!isPublic(id) && published!.length >= PUBLIC_STACKS_MAX)
      throw new Error('You can share at most 12 stacks.')
  }

  async function setPublic(
    id: string,
    group?: CategoryGroup,
    reviewed: ReadonlySet<string> = new Set(),
  ) {
    setError('')
    const target = sharedStackId(id)
    if (group) checkCanShare(id, group.keys.length)
    await change((latest) => {
      const others = latest.filter((entry) => entry.id !== target)
      if (!group) return others
      if (others.length >= PUBLIC_STACKS_MAX)
        throw new Error('You can share at most 12 stacks.')
      return [
        ...others,
        categoryShare(group, group.keys, new Set([...pending, ...reviewed])),
      ]
    })
  }

  return {
    ready,
    sharesLoaded: published !== null,
    isPublic,
    setPublic,
    checkCanShare,
    allowed,
    busy,
    companyOff,
    privacy,
    publicKeys: catalog,
    error,
    setError,
    notice,
  }
}

export type StackSharing = ReturnType<typeof usePublicStacks>
