import {
  Bot,
  Columns3,
  Orbit,
  Plus,
  Route,
  Scissors,
  Trash2,
  Waypoints,
} from 'lucide-react'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { StackBoard } from './AiBoard'
import type { CoverageActions } from './CoverageControls'
import { ItemDialog } from './ItemDialog'
import {
  HideItemsDialog,
  HiddenItemsDialog,
  hiddenItemCount,
} from './HiddenItems'
import { Dialog, LiveRegion, StackTile } from './parts'
import { isCouncil, type LoadedItem } from './useStacks'
import { categoryProblemText, useWorkCategories } from './useWorkCategories'
import { StackGraph } from './graph/StackGraph'
import type { GraphData } from './graph/types'
import { ShareStackDialog, type ShareAttempt } from './ShareStackDialog'
import { usePublicStacks } from './usePublicStacks'
import { useWaitingItems } from './useWaitingItems'
import { cn, primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import { Link } from '@/router/Router'
import { placementOf } from '@/lib/stacks'
import { stackPublishPlan } from '@/services/stackPublishing'
import {
  addCategory,
  categoryNameProblem,
  deleteCategory,
  groupItems,
  hideWaitingItems,
  hideWorkItems,
  isWorkItemHidden,
  MAX_CATEGORIES,
  MAX_CATEGORY_NAME,
  moveToCategory,
  moveWaitingItem,
  removeWaitingItem,
  renameCategory,
  restoreWaitingItems,
  restoreWorkItems,
  UNSORTED,
  workItemKey,
  workStacks,
  type WorkCategoriesDoc,
  type WorkItemKey,
  type WorkItemPlacement,
} from '@/lib/workCategories'
import type { StacksDoc } from '@/types/stack'

type Layout = 'constellation' | 'map' | 'board'

function readLayout(): Layout {
  const query = new URLSearchParams(window.location.search)
  const value = query.get('layout') ?? query.get('view')
  if (value === 'map') return 'map'
  if (value === 'ais' || value === 'board' || value === 'list') return 'board'
  return 'constellation'
}

function writeLayout(layout: Layout) {
  const url = new URL(window.location.href)
  url.searchParams.delete('view')
  if (layout === 'constellation') url.searchParams.delete('layout')
  else url.searchParams.set('layout', layout)
  window.history.replaceState(window.history.state, '', url)
}

function coveredBy(doc: StacksDoc, key: WorkItemKey) {
  return (placementOf(doc, key)?.stacks ?? []).filter((id) =>
    doc.stacks.some((ai) => ai.id === id),
  )
}

export function WorkCategories({
  uid,
  doc,
  items,
  actions,
  refreshItems,
}: {
  uid: string
  doc: StacksDoc
  items: readonly LoadedItem[]
  actions: CoverageActions
  refreshItems: (quiet: boolean) => Promise<void>
}) {
  const categories = useWorkCategories(uid)
  const [layout, setLayout] = useState<Layout>(readLayout)
  const [filter, setFilter] = useState('*')
  const [open, setOpen] = useState<WorkItemKey | null>(null)
  const [moving, setMoving] = useState<WorkItemKey | null>(null)
  const [managing, setManaging] = useState<string | null>(null)
  const [aiSettings, setAiSettings] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const [attempt, setAttempt] = useState<ShareAttempt | null>(null)
  const [working, setWorking] = useState(false)
  const [hideRequest, setHideRequest] = useState<
    readonly WorkItemPlacement[] | null
  >(null)
  const [showHidden, setShowHidden] = useState(false)
  const [visibilityBusy, setVisibilityBusy] = useState(false)
  const [undo, setUndo] = useState<readonly WorkItemPlacement[] | null>(null)
  const undoButton = useRef<HTMLButtonElement>(null)
  const focusUndo = useRef(false)
  const showAllButton = useRef<HTMLButtonElement>(null)
  const [focusMove, setFocusMove] = useState<WorkItemPlacement | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const ready =
    categories.state.status === 'ready' ? categories.state.doc : null
  const byKey = useMemo(
    () => new Map(items.map((item) => [workItemKey(item.kind, item.id), item])),
    [items],
  )
  const waitingState = useWaitingItems(ready, categories.applyDoc, refreshItems)
  const waitingByKey = useMemo(
    () =>
      new Map(waitingState.waiting.map((w) => [w.markerKey as WorkItemKey, w])),
    [waitingState.waiting],
  )
  const visibleWaiting = useMemo(
    () => waitingState.waiting.filter((w) => !w.hidden),
    [waitingState.waiting],
  )
  const hiddenKeys = useMemo(
    () =>
      ready
        ? [
            ...[...byKey.keys()].filter((key) => isWorkItemHidden(ready, key)),
            ...waitingState.waiting
              .filter((w) => w.hidden)
              .map((w) => w.markerKey as WorkItemKey),
          ]
        : [],
    [ready, byKey, waitingState.waiting],
  )
  const groups = useMemo(() => {
    if (!ready) return null
    const grouped = groupItems(ready, items)
    return grouped.some(({ id }) => id === UNSORTED)
      ? grouped
      : [...grouped, { id: UNSORTED, name: 'No stack', keys: [] }]
  }, [ready, items])
  const displayGroups = useMemo(() => {
    if (!groups) return null
    if (!visibleWaiting.length) return groups
    return groups.map((group) => {
      const extra = visibleWaiting
        .filter((w) => w.category === group.id)
        .map((w) => w.markerKey as WorkItemKey)
      return extra.length
        ? { ...group, keys: [...group.keys, ...extra] }
        : group
    })
  }, [groups, visibleWaiting])
  const sharing = usePublicStacks(
    groups,
    byKey,
    working || !!attempt,
    refreshItems,
  )
  const graphData: GraphData = useMemo(
    () => ({
      categories: (displayGroups ?? []).map(({ id, name }) => ({ id, name })),
      items: (displayGroups ?? []).flatMap((group) =>
        group.keys.map((key) => {
          const item = byKey.get(key)
          if (item) {
            return {
              key,
              name: item.name,
              kind: item.kind,
              category: group.id,
              ais: coveredBy(doc, key),
            }
          }
          const waiting = waitingByKey.get(key)!
          return {
            key,
            name: waiting.name,
            kind: waiting.kind,
            category: group.id,
            ais: [],
            pending: true,
          }
        }),
      ),
      ais: doc.stacks.map(({ id, name, color }) => ({
        id,
        name,
        color: getComputedStyle(document.documentElement)
          .getPropertyValue(`--st-c-${color}`)
          .trim(),
      })),
    }),
    [displayGroups, byKey, waitingByKey, doc],
  )
  const currentFilter =
    filter === '' || doc.stacks.some(({ id }) => id === filter) ? filter : '*'
  const matches = (key: WorkItemKey) => {
    if (waitingByKey.has(key))
      return currentFilter === '*' || currentFilter === ''
    const ais = coveredBy(doc, key)
    return (
      currentFilter === '*' ||
      (currentFilter === '' ? !ais.length : ais.includes(currentFilter))
    )
  }
  const visibleKeys = groups?.flatMap(({ keys }) => keys) ?? []
  const total = visibleKeys.length
  const matched = visibleKeys.filter(matches).length
  const categoryOf = (key: WorkItemKey) =>
    waitingByKey.get(key)?.category ?? ready?.by_item[key] ?? UNSORTED

  function restoreFocus() {
    requestAnimationFrame(() => {
      const target = returnFocus.current
      if (target?.isConnected) target.focus()
      else heading.current?.focus()
    })
  }

  function requestHide(keys: readonly WorkItemKey[]) {
    if (!ready || visibilityBusy || attempt) return
    if (!open && !moving)
      returnFocus.current = document.activeElement as HTMLElement
    categories.clearProblem()
    setOpen(null)
    setMoving(null)
    setHideRequest(keys.map((key) => [key, categoryOf(key)]))
  }

  function closeHide() {
    setHideRequest(null)
    categories.clearProblem()
    restoreFocus()
  }

  async function confirmHide() {
    if (!hideRequest || visibilityBusy) return
    setVisibilityBusy(true)
    const ownedPlacements = hideRequest.filter(
      ([key]) => !waitingByKey.has(key),
    )
    const waitingKeys = hideRequest
      .filter(([key]) => waitingByKey.has(key))
      .map(([key]) => key)
    const saved = await categories.change((current) => {
      let next = current
      if (ownedPlacements.length)
        next = hideWorkItems(next, ownedPlacements, new Date())
      if (waitingKeys.length)
        next = hideWaitingItems(next, waitingKeys, new Date())
      return next
    })
    if (saved) {
      focusUndo.current = true
      setUndo(hideRequest)
      setHideRequest(null)
    }
    setVisibilityBusy(false)
  }

  async function showItems(
    placements: readonly WorkItemPlacement[],
    undoing = false,
  ) {
    if (visibilityBusy) return
    setVisibilityBusy(true)
    const ownedPlacements = placements.filter(([key]) => !waitingByKey.has(key))
    const waitingPlacements = placements.filter(([key]) =>
      waitingByKey.has(key),
    )
    const saved = await categories.change((current) => {
      let next = current
      if (ownedPlacements.length)
        next = restoreWorkItems(next, ownedPlacements, new Date())
      if (waitingPlacements.length)
        next = restoreWaitingItems(next, waitingPlacements, new Date())
      return next
    })
    if (saved) {
      const shown = new Set(placements.map(([key]) => key))
      const remaining = hiddenKeys.filter((key) => !shown.has(key))
      setAnnouncement(`Showing ${hiddenItemCount(placements.length)} again.`)
      setUndo((current) => {
        const other = current?.filter(([key]) => !shown.has(key))
        return other?.length ? other : null
      })
      if (showHidden && remaining.length) {
        requestAnimationFrame(() => showAllButton.current?.focus())
      } else {
        setShowHidden(false)
        restoreFocus()
      }
    } else if (undoing) {
      requestAnimationFrame(() => undoButton.current?.focus())
    } else {
      requestAnimationFrame(() => showAllButton.current?.focus())
    }
    setVisibilityBusy(false)
  }

  useLayoutEffect(() => {
    if (!undo || !focusUndo.current) return
    focusUndo.current = false
    const frame = requestAnimationFrame(() => undoButton.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [undo])

  const sharedNames = [
    ...new Set(
      (hideRequest ?? []).flatMap(([, id]) =>
        (groups ?? [])
          .filter((group) => group.id === id && sharing.isPublic(id))
          .map(({ name }) => name),
      ),
    ),
  ]
  const waitingForShares =
    !sharing.sharesLoaded && !!hideRequest?.some(([, id]) => id !== UNSORTED)

  async function saveMove(key: WorkItemKey, target: string) {
    const ok = await categories.change((current) =>
      waitingByKey.has(key)
        ? moveWaitingItem(current, key, target, new Date())
        : moveToCategory(current, key, target, new Date()),
    )
    if (ok)
      setAnnouncement(
        `Moved ${byKey.get(key)?.name ?? waitingByKey.get(key)?.name ?? key} to ${displayGroups?.find(({ id }) => target === id)?.name}.`,
      )
    return ok
  }

  async function startShare(id: string, adding?: WorkItemKey) {
    const group = groups?.find((entry) => entry.id === id)
    if (!group || working) return
    setWorking(true)
    sharing.setError('')
    try {
      if (!adding && sharing.isPublic(id)) {
        await sharing.setPublic(id)
        return
      }
      if (
        visibleWaiting.some((w) => w.category === id) ||
        (adding && waitingByKey.has(adding))
      ) {
        throw new Error(
          "You can't share this stack while an item in it is still waiting for its check.",
        )
      }
      const keys = [...new Set([...group.keys, ...(adding ? [adding] : [])])]
      sharing.checkCanShare(id, keys.length)
      const blockers = keys.filter((key) => !sharing.allowed(key))
      if (blockers.length && sharing.privacy)
        throw new Error(
          'On a private account, first share these items with friends before sharing the stack with approved followers.',
        )
      // Check council dependencies as well as the cards directly in the stack.
      const candidates = keys.filter(
        (key) => blockers.includes(key) || byKey.get(key)?.kind === 'council',
      )
      const entries =
        candidates.length && !sharing.privacy
          ? await stackPublishPlan(candidates, uid)
          : []
      if (entries.length) setAttempt({ categoryId: id, adding, entries })
      else if (adding) await saveMove(adding, id)
      else await sharing.setPublic(id, group)
    } catch (error) {
      sharing.setError(
        error instanceof Error ? error.message : 'Could not share this stack.',
      )
      restoreFocus()
    } finally {
      setWorking(false)
    }
  }

  async function moveItem(key: WorkItemKey, target: string) {
    if (categoryOf(key) === target || working || attempt) return
    const sharedTarget = sharing.isPublic(target)
    if (!open && !moving)
      returnFocus.current = document.activeElement as HTMLElement
    if (sharedTarget) setOpen(null)
    setMoving(null)
    if (sharedTarget) await startShare(target, key)
    else if (await saveMove(key, target)) {
      if (layout === 'board' && moving) setFocusMove([key, target])
    } else restoreFocus()
  }

  useLayoutEffect(() => {
    if (!focusMove) return
    const [key, target] = focusMove
    if (
      !displayGroups?.some(
        (group) => group.id === target && group.keys.includes(key),
      )
    )
      return
    // The old dialog restores focus when it closes. Wait for the destination
    // card to be committed before transferring focus to its Move button.
    const frame = requestAnimationFrame(() => {
      const button = [
        ...document.querySelectorAll<HTMLButtonElement>('[data-move-key]'),
      ].find((element) => element.dataset.moveKey === key)
      if (button) {
        button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        button.focus({ preventScroll: true })
      } else heading.current?.focus()
      setFocusMove(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [focusMove, displayGroups])

  function showItem(key: WorkItemKey, move = false) {
    returnFocus.current = document.activeElement as HTMLElement
    if (move) setMoving(key)
    else setOpen(key)
  }

  const activeItem = open && byKey.get(open)
  const activeWaiting = !activeItem && open ? waitingByKey.get(open) : undefined
  const moveItemName =
    moving && (byKey.get(moving)?.name ?? waitingByKey.get(moving)?.name)
  const selectedAi = doc.stacks.find(({ id }) => id === currentFilter)
  const setupAi = (action: () => void) => {
    setAiSettings(false)
    action()
  }
  const options = [
    { id: '*', name: 'All' },
    ...doc.stacks,
    { id: '', name: 'No AI yet' },
  ]

  return (
    <main className="w-full flex-1 space-y-4 px-4 pt-6 pb-16 sm:px-6">
      <LiveRegion text={announcement} />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-3xl font-semibold tracking-[-0.02em] text-fg outline-none"
        >
          Stacks
        </h1>
        <div
          role="group"
          aria-label="View"
          className="inline-flex max-w-full flex-wrap rounded-full bg-surface p-1"
        >
          {(
            [
              ['constellation', 'Constellation', Orbit],
              ['map', 'Map', Waypoints],
              ['board', 'Board', Columns3],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={layout === value}
              onClick={() => {
                setLayout(value)
                writeLayout(value)
              }}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-full px-3 sm:px-3.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg',
                layout === value
                  ? 'bg-fg text-page'
                  : 'text-fg-muted hover:text-fg',
              )}
            >
              <Icon className="size-4" aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter by AI"
          className="flex flex-wrap gap-2"
        >
          {options.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              aria-pressed={currentFilter === id}
              onClick={() => setFilter(id)}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg',
                currentFilter === id
                  ? 'bg-fg text-page'
                  : 'bg-surface-2 text-fg hover:bg-surface',
              )}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hiddenKeys.length > 0 && (
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => {
                returnFocus.current = document.activeElement as HTMLElement
                categories.clearProblem()
                setShowHidden(true)
              }}
            >
              Hidden ({hiddenKeys.length})
            </button>
          )}
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => setAiSettings(true)}
          >
            <Bot className="size-4" aria-hidden="true" /> Your AIs
          </button>
        </div>
      </div>
      <p role="status" className="text-sm text-fg-muted">
        {selectedAi
          ? `${selectedAi.name} handles ${matched} of ${total} items`
          : currentFilter === ''
            ? `${matched} of ${total} items have no AI yet`
            : hiddenItemCount(total)}
        {visibleWaiting.length > 0 && `, ${visibleWaiting.length} waiting`}
        {hiddenKeys.length > 0 && `, ${hiddenKeys.length} hidden`}
      </p>
      {((categories.problem && !hideRequest && !showHidden) ||
        sharing.error) && (
        <p role="alert" className="text-sm text-danger-text">
          {(!hideRequest && !showHidden && categories.problem) || sharing.error}
        </p>
      )}
      {waitingState.notices.map((msg, index) => (
        <div
          key={msg}
          role="status"
          className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-fg"
        >
          <span>{msg}</span>
          <button
            type="button"
            onClick={() => waitingState.dismissNotice(index)}
            className="shrink-0 font-semibold text-fg underline underline-offset-4"
          >
            Dismiss
          </button>
        </div>
      ))}
      {undo && (
        <div className="flex flex-wrap items-center gap-2 border border-line bg-surface px-3 py-2 text-sm">
          <p role="status">
            {hiddenItemCount(undo.length)} hidden from Stacks.
          </p>
          <button
            type="button"
            ref={undoButton}
            disabled={visibilityBusy}
            className={secondaryButtonClass}
            onClick={() => void showItems(undo, true)}
          >
            Undo
          </button>
        </div>
      )}
      {sharing.notice && (
        <p role="status" className="text-sm text-fg-muted">
          {sharing.notice}
        </p>
      )}
      {categories.state.status === 'loading' && (
        <p role="status">Loading your stacks…</p>
      )}
      {categories.state.status === 'error' && (
        <div role="alert" className="space-y-3">
          <p className="text-danger-text">{categories.state.error}</p>
          <button
            type="button"
            onClick={() => void categories.reload()}
            className={secondaryButtonClass}
          >
            Try again
          </button>
        </div>
      )}
      {displayGroups &&
        (layout === 'board' ? (
          <StackBoard
            groups={displayGroups}
            items={byKey}
            waitingItems={waitingByKey}
            ais={doc.stacks}
            coverage={(key) => coveredBy(doc, key)}
            matches={matches}
            sharing={sharing}
            onEdit={setManaging}
            onOpen={showItem}
            onMove={(key, id) => void moveItem(key, id)}
            onPickMove={(key) => showItem(key, true)}
            onHide={requestHide}
            onShare={(id) => {
              returnFocus.current = document.activeElement as HTMLElement
              void startShare(id)
            }}
          />
        ) : (
          <StackGraph
            key={layout}
            variant={layout}
            data={graphData}
            openKey={open}
            aiFilter={currentFilter}
            className="h-[calc(100dvh-18rem)] min-h-[400px] sm:h-[calc(100dvh-14.5rem)]"
            onMove={(key, to) => void moveItem(key as WorkItemKey, to)}
            onOpen={(key) => showItem(key as WorkItemKey)}
          />
        ))}
      {activeItem && ready && open && (
        <ItemDialog
          item={activeItem}
          doc={doc}
          categories={workStacks(ready)}
          categoryId={categoryOf(open)}
          onCategory={(id) => void moveItem(open, id)}
          onHide={() => requestHide([open])}
          actions={actions}
          onClose={() => setOpen(null)}
        />
      )}
      {activeWaiting && ready && open && (
        <Dialog
          title={activeWaiting.name}
          caption={
            <span className="capitalize">
              {activeWaiting.kind} · Pending verification
            </span>
          }
          onClose={() => setOpen(null)}
          size="sm"
          footer={
            <>
              <button
                type="button"
                onClick={() => {
                  const key = open
                  setOpen(null)
                  void categories.change((current) =>
                    removeWaitingItem(current, key, new Date()),
                  )
                }}
                className={secondaryButtonClass}
              >
                Remove
              </button>
              <button
                type="button"
                onClick={() => requestHide([open])}
                className={secondaryButtonClass}
              >
                Hide from Stacks
              </button>
              <button
                type="button"
                onClick={() => setOpen(null)}
                className={secondaryButtonClass}
              >
                Done
              </button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="text-sm text-fg-muted">
              Waiting for AgentLemon&apos;s check. Your AIs can&apos;t load or
              run this item until it passes.
            </p>
            <label className="block">
              <span className="text-sm font-medium text-fg">Stack</span>
              <select
                value={categoryOf(open)}
                onChange={(event) => void moveItem(open, event.target.value)}
                data-autofocus
                className="mt-1 block min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-fg"
              >
                <option value={UNSORTED}>No stack</option>
                {workStacks(ready).map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Dialog>
      )}
      {moving && moveItemName && displayGroups && (
        <Dialog
          title={`Move ${moveItemName}`}
          size="sm"
          onClose={() => setMoving(null)}
        >
          <div className="grid gap-2">
            {displayGroups.map(({ id, name }) => (
              <button
                type="button"
                key={id}
                className={secondaryButtonClass}
                disabled={categoryOf(moving) === id}
                data-autofocus={
                  displayGroups.find(({ id }) => categoryOf(moving) !== id)
                    ?.id === id
                    ? ''
                    : undefined
                }
                onClick={() => void moveItem(moving, id)}
              >
                {name}
              </button>
            ))}
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => requestHide([moving])}
            >
              Hide from Stacks
            </button>
          </div>
        </Dialog>
      )}
      {hideRequest && (
        <HideItemsDialog
          items={hideRequest}
          byKey={byKey}
          waitingByKey={waitingByKey}
          sharedNames={sharedNames}
          busy={visibilityBusy}
          waitingForShares={waitingForShares}
          problem={categories.problem}
          onHide={() => void confirmHide()}
          onClose={closeHide}
        />
      )}
      {showHidden && hiddenKeys.length > 0 && (
        <HiddenItemsDialog
          keys={hiddenKeys}
          byKey={byKey}
          waitingByKey={waitingByKey}
          busy={visibilityBusy}
          problem={categories.problem}
          showAllButton={showAllButton}
          onShow={(keys) => void showItems(keys.map((key) => [key, UNSORTED]))}
          onClose={() => {
            setShowHidden(false)
            categories.clearProblem()
            restoreFocus()
          }}
        />
      )}
      {managing && ready && (
        <CategoryDialog
          id={managing}
          onClose={() => {
            setManaging(null)
            requestAnimationFrame(() => {
              if (document.activeElement === document.body)
                heading.current?.focus()
            })
          }}
          doc={ready}
          change={categories.change}
          announce={setAnnouncement}
          beforeDelete={async (id) => {
            if (sharing.isPublic(id)) await sharing.setPublic(id)
          }}
          count={groups?.find(({ id }) => id === managing)?.keys.length ?? 0}
        />
      )}
      {aiSettings && (
        <Dialog
          title="Your AIs"
          onClose={() => setAiSettings(false)}
          size="sm"
          footer={
            <>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => setupAi(actions.rules)}
              >
                <Route className="size-4" /> Routing rules
              </button>
              <button
                type="button"
                className={primaryButtonClass}
                onClick={() => setupAi(actions.addAi)}
              >
                <Plus className="size-4" /> Add AI
              </button>
            </>
          }
        >
          <ul className="space-y-2">
            {doc.stacks.map((ai) => (
              <li key={ai.id}>
                <Link to={`/stacks/${ai.id}`} className={secondaryButtonClass}>
                  <StackTile stack={ai} size="sm" /> {ai.name} settings
                </Link>
              </li>
            ))}
          </ul>
          {items.some(isCouncil) && (
            <fieldset className="mt-4 space-y-2">
              <legend className="text-sm font-semibold">
                Split across AIs
              </legend>
              {items.filter(isCouncil).map((council) => (
                <button
                  key={council.id}
                  type="button"
                  className={secondaryButtonClass}
                  onClick={() => setupAi(() => actions.openSplit(council.id))}
                >
                  <Scissors className="size-4" /> {council.name}
                </button>
              ))}
            </fieldset>
          )}
        </Dialog>
      )}
      {attempt && (
        <ShareStackDialog
          attempt={attempt}
          taken={[...byKey.keys(), ...(sharing.publicKeys ?? [])]}
          onClose={() => {
            setAttempt(null)
            restoreFocus()
          }}
          onRetry={() => {
            setAttempt(null)
            void startShare(attempt.categoryId, attempt.adding)
          }}
          onFinish={async (destinations) => {
            const group = groups?.find(({ id }) => id === attempt.categoryId)
            if (!group) throw new Error('This stack was deleted.')
            const added =
              attempt.adding &&
              (destinations.get(attempt.adding) ?? attempt.adding)
            if (added && !(await saveMove(added, group.id)))
              throw new Error('Could not move the item into the stack.')
            const keys = [
              ...new Set([
                ...group.keys.map((key) => destinations.get(key) ?? key),
                ...(added ? [added] : []),
              ]),
            ]
            await sharing.setPublic(
              group.id,
              { ...group, keys },
              new Set(destinations.values()),
            )
            if (!added) await categories.reload()
            await refreshItems(true)
          }}
          onPartial={async () => {
            if (sharing.isPublic(attempt.categoryId))
              await sharing.setPublic(attempt.categoryId)
            await categories.reload()
            await refreshItems(true)
          }}
        />
      )}
    </main>
  )
}
/** Add a category, or rename and delete one. */
function CategoryDialog({
  id,
  doc,
  count,
  beforeDelete,
  change,
  announce,
  onClose,
}: {
  id: string | 'new'
  doc: WorkCategoriesDoc
  count: number
  beforeDelete: (id: string) => Promise<void>
  change: ReturnType<typeof useWorkCategories>['change']
  announce: (text: string) => void
  onClose: () => void
}) {
  const current = doc.categories.find((entry) => entry.id === id)
  const [name, setName] = useState(current?.name ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const field = useId()

  async function save() {
    const problem = categoryNameProblem(doc, name, current?.id)
    if (problem) return setError(categoryProblemText(problem))
    if (!current && workStacks(doc).length >= MAX_CATEGORIES)
      return setError(categoryProblemText('limit'))
    const ok = await change((latest) =>
      current
        ? renameCategory(latest, current.id, name, new Date())
        : addCategory(latest, name, new Date()),
    )
    if (ok) {
      announce(current ? 'Stack renamed.' : `Created stack ${name.trim()}.`)
      onClose()
    }
  }

  async function remove() {
    if (!current) return
    setSaving(true)
    let ok = false
    try {
      await beforeDelete(current.id)
      ok = await change((latest) =>
        deleteCategory(latest, current.id, new Date()),
      )
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Could not delete this stack.',
      )
    } finally {
      setSaving(false)
    }
    if (ok) {
      announce('Stack deleted. Its items are now in No stack.')
      onClose()
    }
  }

  return (
    <Dialog
      title={current ? 'Edit stack' : 'New stack'}
      onClose={onClose}
      size="sm"
      footer={
        confirming ? (
          <>
            <p className="mr-auto text-sm text-fg">
              Delete {current?.name}? Its {count}{' '}
              {count === 1 ? 'item goes' : 'items go'} back to No stack.
            </p>
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => setConfirming(false)}
            >
              Keep it
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              onClick={() => void remove()}
              disabled={saving}
            >
              Delete stack
            </button>
          </>
        ) : (
          <>
            {current && (
              <button
                type="button"
                className={cn(secondaryButtonClass, 'mr-auto')}
                onClick={() => setConfirming(true)}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                Delete
              </button>
            )}
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              form={`${field}-form`}
              className={primaryButtonClass}
            >
              {current ? 'Save name' : 'Add stack'}
            </button>
          </>
        )
      }
    >
      <form
        id={`${field}-form`}
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <label htmlFor={field} className="text-sm font-medium text-fg">
          Name
        </label>
        <input
          id={field}
          value={name}
          data-autofocus
          maxLength={MAX_CATEGORY_NAME + 10}
          onChange={(event) => {
            setName(event.target.value)
            setError('')
          }}
          aria-invalid={!!error}
          className="mt-1 block min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-fg"
        />
        {error && (
          <p role="alert" className="mt-1 text-sm text-danger-text">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  )
}
