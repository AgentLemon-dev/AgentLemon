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
import { Dialog, LiveRegion, StackTile } from './parts'
import { isCouncil, type LoadedItem } from './useStacks'
import { categoryProblemText, useWorkCategories } from './useWorkCategories'
import { StackGraph } from './graph/StackGraph'
import type { GraphData } from './graph/types'
import { ShareStackDialog, type ShareAttempt } from './ShareStackDialog'
import { usePublicStacks } from './usePublicStacks'
import { cn, primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import { Link } from '@/router/Router'
import { placementOf } from '@/lib/stacks'
import { stackPublishPlan } from '@/services/stackPublishing'
import {
  addCategory,
  categoryNameProblem,
  deleteCategory,
  groupItems,
  MAX_CATEGORIES,
  MAX_CATEGORY_NAME,
  moveToCategory,
  renameCategory,
  UNSORTED,
  workItemKey,
  type WorkCategoriesDoc,
  type WorkItemKey,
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
  const [focusMove, setFocusMove] = useState<WorkItemKey | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const ready =
    categories.state.status === 'ready' ? categories.state.doc : null
  const byKey = useMemo(
    () => new Map(items.map((item) => [workItemKey(item.kind, item.id), item])),
    [items],
  )
  const groups = useMemo(() => {
    if (!ready) return null
    const grouped = groupItems(ready, items)
    return grouped.some(({ id }) => id === UNSORTED)
      ? grouped
      : [...grouped, { id: UNSORTED, name: 'No stack', keys: [] }]
  }, [ready, items])
  const sharing = usePublicStacks(
    groups,
    byKey,
    ready?.by_item,
    working || !!attempt,
    refreshItems,
  )
  const graphData: GraphData = useMemo(
    () => ({
      categories: (groups ?? []).map(({ id, name }) => ({ id, name })),
      items: (groups ?? []).flatMap((group) =>
        group.keys.map((key) => {
          const item = byKey.get(key)!
          return {
            key,
            name: item.name,
            kind: item.kind,
            category: group.id,
            ais: coveredBy(doc, key),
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
    [groups, byKey, doc],
  )
  const currentFilter =
    filter === '' || doc.stacks.some(({ id }) => id === filter) ? filter : '*'
  const matches = (key: WorkItemKey) => {
    const ais = coveredBy(doc, key)
    return (
      currentFilter === '*' ||
      (currentFilter === '' ? !ais.length : ais.includes(currentFilter))
    )
  }
  const matched = [...byKey.keys()].filter(matches).length
  const categoryOf = (key: WorkItemKey) => ready?.by_item[key] ?? UNSORTED

  function restoreFocus() {
    requestAnimationFrame(() => {
      const target = returnFocus.current
      if (target?.isConnected) target.focus()
      else heading.current?.focus()
    })
  }

  async function saveMove(key: WorkItemKey, target: string) {
    const ok = await categories.change((current) =>
      moveToCategory(current, key, target, new Date()),
    )
    if (ok)
      setAnnouncement(
        `Moved ${byKey.get(key)?.name ?? key} to ${groups?.find(({ id }) => target === id)?.name}.`,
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
      const keys = [...new Set([...group.keys, ...(adding ? [adding] : [])])]
      sharing.checkCanShare(id, keys.length)
      const blockers = keys.filter((key) => !sharing.allowed(key))
      if (blockers.some((key) => byKey.get(key)?.bookmark))
        throw new Error(
          'A bookmarked item is no longer public. Move it out before sharing.',
        )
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
      if (layout === 'board' && moving) setFocusMove(key)
    } else restoreFocus()
  }

  useLayoutEffect(() => {
    if (!focusMove) return
    const button = [
      ...document.querySelectorAll<HTMLButtonElement>('[data-move-key]'),
    ].find((element) => element.dataset.moveKey === focusMove)
    if (button) {
      button.focus({ preventScroll: true })
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    } else heading.current?.focus()
    setFocusMove(null)
  }, [focusMove, groups])

  function showItem(key: WorkItemKey, move = false) {
    returnFocus.current = document.activeElement as HTMLElement
    if (move) setMoving(key)
    else setOpen(key)
  }

  const activeItem = open && byKey.get(open)
  const moveItemName = moving && byKey.get(moving)?.name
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
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() => setAiSettings(true)}
        >
          <Bot className="size-4" aria-hidden="true" /> Your AIs
        </button>
      </div>
      <p role="status" className="text-sm text-fg-muted">
        {selectedAi
          ? `${selectedAi.name} handles ${matched} of ${byKey.size} items`
          : currentFilter === ''
            ? `${matched} of ${byKey.size} items have no AI yet`
            : `${byKey.size} ${byKey.size === 1 ? 'item' : 'items'}`}
      </p>
      {(categories.problem || sharing.error) && (
        <p role="alert" className="text-sm text-danger-text">
          {categories.problem || sharing.error}
        </p>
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
      {groups &&
        (layout === 'board' ? (
          <StackBoard
            groups={groups}
            items={byKey}
            ais={doc.stacks}
            coverage={(key) => coveredBy(doc, key)}
            matches={matches}
            sharing={sharing}
            onEdit={setManaging}
            onOpen={showItem}
            onMove={(key, id) => void moveItem(key, id)}
            onPickMove={(key) => showItem(key, true)}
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
          categories={ready.categories}
          categoryId={categoryOf(open)}
          onCategory={(id) => void moveItem(open, id)}
          actions={actions}
          onClose={() => setOpen(null)}
        />
      )}
      {moving && moveItemName && groups && (
        <Dialog
          title={`Move ${moveItemName}`}
          size="sm"
          onClose={() => setMoving(null)}
        >
          <div className="grid gap-2">
            {groups.map(({ id, name }) => (
              <button
                type="button"
                key={id}
                className={secondaryButtonClass}
                disabled={categoryOf(moving) === id}
                data-autofocus={
                  groups.find(({ id }) => categoryOf(moving) !== id)?.id === id
                    ? ''
                    : undefined
                }
                onClick={() => void moveItem(moving, id)}
              >
                {name}
              </button>
            ))}
          </div>
        </Dialog>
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
    if (!current && doc.categories.length >= MAX_CATEGORIES)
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
