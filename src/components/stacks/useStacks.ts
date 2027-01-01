/**
 * The Stacks page's data: the user's own items, the stacks doc, and the
 * activity log, plus every change as an optimistic write (ST-3).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  addStack as addStackTo,
  copyItem,
  createStarterDoc,
  deleteStack as deleteStackFrom,
  MAX_PLACEMENTS,
  moveItem,
  parseItemKey,
  removeFromStack,
  setCouncilSplit,
  stackName,
  updateStack as updateStackIn,
  type StackCouncilMember,
  type StackItem,
  type StackStart,
} from '@/lib/stacks'
import { extractItemText } from '@/lib/portability'
import {
  optimisticChange,
  stackStore,
  type StackChange,
  type StacksSnapshot,
  type StackStore,
} from '@/services/stackStore'
import {
  createStackWriteQueue,
  describeStackLoadError,
  isStale,
  liveStatus,
  retryDelay,
  sameValue,
  type Connection,
} from './live'
import type {
  ActivityEvent,
  ItemKey,
  Stack,
  StackActivityDoc,
  StackApp,
  StacksDoc,
} from '@/types/stack'

export interface LoadedItem extends StackItem {
  name: string
  text: string
  visibility?: 'public' | 'friends' | 'private'
  reviewStatus?: 'pending' | 'approved' | 'rejected'
  tags: readonly string[]
  /** Set on a bookmark an AI uses: someone else's public item, a link at one version. */
  bookmark?: { author: string; version: string }
}

export type CouncilItem = LoadedItem & {
  members: readonly StackCouncilMember[]
}

export function isCouncil(item: LoadedItem): item is CouncilItem {
  return item.kind === 'council' && Array.isArray(item.members)
}

export interface RecentMove {
  key: ItemKey
  from: string | null
  to: string | null
  copy: boolean
  at: string
}

/** Every item the user owns, at most MAX_PLACEMENTS of them. */
async function loadOwnItems(): Promise<LoadedItem[]> {
  const [{ listMyAgents }, { listMySkills }, { councilStore }] =
    await Promise.all([
      import('@/services/agents'),
      import('@/services/skills'),
      import('@/services/councilStore'),
    ])
  const items: LoadedItem[] = []
  const full = () => items.length >= MAX_PLACEMENTS

  let after: string | undefined
  do {
    const page = await listMyAgents(50, after)
    for (const record of page.items)
      items.push({
        kind: 'agent',
        id: record.id,
        version: record.version,
        name: record.name,
        description: record.description,
        tags: record.tags,
        origin_app: record.origin_app ?? null,
        visibility: record.visibility,
        reviewStatus: record.review_status,
        text: extractItemText(record),
      })
    after = page.items.length < 50 ? undefined : (page.cursor ?? undefined)
  } while (after && !full())

  after = undefined
  do {
    const page = await listMySkills(20, after)
    for (const record of page.items)
      items.push({
        kind: 'skill',
        id: record.id,
        version: record.version,
        name: record.title || record.name,
        description: record.description,
        tags: record.tags,
        origin_app: record.origin_app ?? null,
        visibility: record.visibility,
        reviewStatus: record.review_status,
        text: extractItemText(record),
      })
    after = page.items.length < 20 ? undefined : (page.cursor ?? undefined)
  } while (after && !full())

  const councils = await councilStore()
  after = undefined
  do {
    const page = await councils.listMine(after)
    for (const record of page.items)
      items.push({
        kind: 'council',
        id: record.id,
        version: record.version,
        name: record.name,
        description: record.description,
        tags: record.tags,
        origin_app: record.origin_app ?? null,
        visibility: record.visibility,
        reviewStatus: record.review_status,
        text: extractItemText(record),
        members: record.members.map(({ ref, role, order }) => ({
          ref: { kind: ref.kind, id: ref.id, version: ref.version },
          role,
          order,
        })),
      })
    after = page.cursor ?? undefined
  } while (after && !full())

  return items.slice(0, MAX_PLACEMENTS)
}

function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.'
}

/** A clock that ticks every 30 seconds, for "4 min ago" and the metrics. */
export function useNow(interval = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), interval)
    return () => window.clearInterval(timer)
  }, [interval])
  return now
}

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(
    () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches,
  )
  useEffect(() => {
    const list = window.matchMedia?.(query)
    if (!list) return
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return matches
}

/** False while the tab is hidden, so the map can hold still. */
export function usePageVisible() {
  const [visible, setVisible] = useState(
    () => typeof document === 'undefined' || !document.hidden,
  )
  useEffect(() => {
    const update = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return visible
}

export function useStacks() {
  const visible = usePageVisible()
  const [items, setItems] = useState<LoadedItem[]>([])
  const [itemsReady, setItemsReady] = useState(false)
  const [doc, setDoc] = useState<StacksDoc | null>(null)
  const [activity, setActivity] = useState<StackActivityDoc | null>(null)
  /** True once the listener has delivered the stacks document at least once. */
  const [docReady, setDocReady] = useState(false)
  const [itemsError, setItemsError] = useState<string | null>(null)
  const [listenError, setListenError] = useState<string | null>(null)
  const [connection, setConnection] = useState<Connection>('connecting')
  /** Bumped to open the listeners again after an error. */
  const [retry, setRetry] = useState(0)
  const failures = useRef(0)
  const [announcement, setAnnouncement] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [recentMoves, setRecentMoves] = useState<RecentMove[]>([])
  const [lastMove, setLastMove] = useState<RecentMove | null>(null)
  const store = useRef<StackStore | null>(null)
  const docRef = useRef<StacksDoc | null>(null)
  const activityRef = useRef<StackActivityDoc | null>(null)
  const docReadyRef = useRef(false)
  /** The page's own writes in flight, and the snapshot held back meanwhile. */
  const pending = useRef(0)
  const [queueWrite] = useState(createStackWriteQueue)
  const loadRequest = useRef(0)
  const mounted = useRef(false)
  const announcementTimer = useRef<number | undefined>(undefined)
  const held = useRef<StacksSnapshot | null>(null)
  docRef.current = doc
  activityRef.current = activity

  // The user's items: one load. They change only when the user saves or
  // deletes an item, which happens on other pages.
  const loadItems = useCallback(async (quiet = false) => {
    const request = ++loadRequest.current
    if (!quiet) setItemsReady(false)
    setItemsError(null)
    try {
      const loaded = await loadOwnItems()
      if (loadRequest.current !== request) return
      setItems(loaded)
      setItemsReady(true)
    } catch (failure) {
      if (!quiet && loadRequest.current === request)
        setItemsError(describeStackLoadError(failure))
    }
  }, [])
  useEffect(() => {
    mounted.current = true
    void loadItems()
    return () => {
      mounted.current = false
      loadRequest.current++
      window.clearTimeout(announcementTimer.current)
    }
  }, [loadItems])

  /** Show a snapshot, skipping whatever it only echoes. */
  const receive = useCallback((snapshot: StacksSnapshot) => {
    if (!sameValue(snapshot.doc, docRef.current)) {
      docRef.current = snapshot.doc
      setDoc(snapshot.doc)
    }
    if (!sameValue(snapshot.activity, activityRef.current)) {
      activityRef.current = snapshot.activity
      setActivity(snapshot.activity)
    }
    if (!docReadyRef.current) {
      docReadyRef.current = true
      setDocReady(true)
    }
  }, [])

  // Listen to both documents while the tab is visible. Hidden, the listeners
  // close (no reads, and the chip says Paused); back, they open again.
  useEffect(() => {
    if (!visible) return
    let cancelled = false
    let stop: (() => void) | undefined
    let retryTimer: number | undefined
    setConnection('connecting')
    const firstSnapshotTimer = window.setTimeout(() => {
      if (docReadyRef.current) return
      setConnection('offline')
      setListenError('Your stacks could not be read.')
    }, 10_000)
    const fail = (failure: unknown) => {
      if (cancelled) return
      window.clearTimeout(firstSnapshotTimer)
      setConnection('offline')
      setListenError(describeStackLoadError(failure))
      retryTimer = window.setTimeout(
        () => setRetry((count) => count + 1),
        retryDelay(failures.current++),
      )
    }
    void (async () => {
      try {
        store.current ??= await stackStore()
        if (cancelled) return
        stop = store.current.subscribe((snapshot) => {
          if (cancelled) return
          setConnection(snapshot.fromServer ? 'live' : 'offline')
          if (snapshot.fromServer) failures.current = 0
          // A cached miss before the first server answer can't distinguish
          // an empty account from an offline browser.
          if (!docReadyRef.current && !snapshot.fromServer && !snapshot.doc)
            return
          window.clearTimeout(firstSnapshotTimer)
          setListenError(null)
          if (pending.current > 0) {
            held.current = snapshot
            return
          }
          receive(snapshot)
        }, fail)
      } catch (failure) {
        fail(failure)
      }
    })()
    return () => {
      cancelled = true
      stop?.()
      window.clearTimeout(firstSnapshotTimer)
      window.clearTimeout(retryTimer)
    }
  }, [visible, retry, receive])

  const reload = useCallback(async () => {
    setListenError(null)
    failures.current = 0
    setRetry((count) => count + 1)
    await loadItems()
  }, [loadItems])

  // After the first answer, a dropped listener is shown by the chip, not as
  // an error page: the last data stays on screen.
  const error = itemsError ?? (docReady ? null : listenError)
  const status: 'loading' | 'ready' | 'error' =
    docReady && itemsReady ? 'ready' : error ? 'error' : 'loading'

  const say = useCallback((text: string) => {
    if (!mounted.current) return
    // A new string each time, so a repeated move is announced again.
    setAnnouncement('')
    window.clearTimeout(announcementTimer.current)
    announcementTimer.current = window.setTimeout(
      () => setAnnouncement(text),
      30,
    )
  }, [])

  /** Apply one change. Returns false (and says why) when the write failed. */
  const apply = useCallback(
    (
      change: StackChange,
      events: Omit<ActivityEvent, 'at'>[] = [],
      done?: string,
    ) =>
      queueWrite(async (): Promise<boolean> => {
        const current = docRef.current
        if (!current || !store.current) return false
        setProblem(null)
        pending.current++
        try {
          // Check the change locally first so a cap error never flashes.
          change(current)
          await optimisticChange(
            store.current,
            current,
            change,
            (next, log) => {
              docRef.current = next
              setDoc(next)
              if (log) {
                activityRef.current = log
                setActivity(log)
              }
            },
            events,
          )
          if (done) say(done)
          return true
        } catch (failure) {
          const text = `Not saved. ${message(failure)}`
          setProblem(text)
          say(text)
          return false
        } finally {
          pending.current--
          const snapshot = held.current
          if (pending.current === 0 && snapshot) {
            held.current = null
            // Drop a snapshot older than what the write just showed; the
            // listener sends the saved state again right after the commit.
            if (!isStale(snapshot.doc, docRef.current)) receive(snapshot)
          }
        }
      }),
    [queueWrite, say, receive],
  )

  const setup = useCallback(
    async (apps?: readonly StackApp[]) => {
      if (!store.current) return null
      setProblem(null)
      try {
        const created = await store.current.create(
          createStarterDoc(items, new Date(), apps),
        )
        docRef.current = created
        setDoc(created)
        say('Your AIs are ready.')
        return created
      } catch (failure) {
        setProblem(message(failure))
        return null
      }
    },
    [items, say],
  )

  const nameOf = useCallback((key: ItemKey) => parseItemKey(key)?.id ?? key, [])

  const move = useCallback(
    async (key: ItemKey, from: string | null, to: string, copy = false) => {
      const current = docRef.current
      if (!current) return false
      const target = stackName(current, to)
      const ok = await apply(
        (base) =>
          copy
            ? copyItem(base, key, to, new Date())
            : moveItem(base, key, from, to, new Date()),
        [
          {
            type: 'move',
            stack: to,
            item: key,
            ...(copy && { detail: 'copy' }),
          },
        ],
        copy
          ? `Also kept ${nameOf(key)} on ${target}`
          : `Moved ${nameOf(key)} to ${target}`,
      )
      if (ok) {
        const entry: RecentMove = {
          key,
          from,
          to,
          copy,
          at: new Date().toISOString(),
        }
        setLastMove(entry)
        setRecentMoves((list) => [entry, ...list].slice(0, 10))
      }
      return ok
    },
    [apply, nameOf],
  )

  const remove = useCallback(
    async (key: ItemKey, from: string) => {
      const current = docRef.current
      if (!current) return false
      const ok = await apply(
        (base) => removeFromStack(base, key, from, new Date()),
        [{ type: 'move', item: key }],
        `Took ${nameOf(key)} off ${stackName(current, from)}`,
      )
      if (ok)
        setRecentMoves((list) =>
          [
            { key, from, to: null, copy: false, at: new Date().toISOString() },
            ...list,
          ].slice(0, 10),
        )
      return ok
    },
    [apply, nameOf],
  )

  const saveSplit = useCallback(
    async (councilId: string, members: Record<string, string>) => {
      const current = docRef.current
      if (!current) return false
      const names = [...new Set(Object.values(members))].map((id) =>
        stackName(current, id),
      )
      return apply(
        (base) => setCouncilSplit(base, councilId, members, new Date()),
        [
          {
            type: 'split',
            item: `council:${councilId}`,
            detail: names.join(' and '),
          },
        ],
        `Saved the split for ${councilId}`,
      )
    },
    [apply],
  )

  const addStack = useCallback(
    async (input: Omit<Stack, 'id' | 'last_read_at'>, start: StackStart) => {
      const current = docRef.current
      if (!current) return null
      let created: Stack | null = null
      const ok = await apply(
        (base) => {
          const result = addStackTo(base, input, start, items, new Date())
          created = result.stack
          return result.doc
        },
        [],
        `Added the ${input.name} stack`,
      )
      return ok ? created : null
    },
    [apply, items],
  )

  const updateStack = useCallback(
    (id: string, patch: Partial<Omit<Stack, 'id'>>) =>
      apply((base) => updateStackIn(base, id, patch, new Date())),
    [apply],
  )

  const deleteStack = useCallback(
    async (id: string) => {
      const current = docRef.current
      if (!current) return false
      return apply(
        (base) => deleteStackFrom(base, id, new Date()),
        [],
        `Removed ${stackName(current, id)}. Your items are still in your library.`,
      )
    },
    [apply],
  )

  return {
    status,
    error,
    problem,
    items,
    doc,
    activity,
    announcement,
    recentMoves,
    lastMove,
    live: liveStatus(visible, connection),
    reload,
    refreshItems: loadItems,
    setup,
    apply,
    move,
    remove,
    saveSplit,
    addStack,
    updateStack,
    deleteStack,
    clearProblem: () => setProblem(null),
  }
}

export type StacksState = ReturnType<typeof useStacks>
