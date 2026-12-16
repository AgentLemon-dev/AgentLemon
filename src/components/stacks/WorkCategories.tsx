import { Layers, LayoutGrid, Orbit, Plus, Trash2 } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { CategoryBoard } from '@/components/stacks/CategoryBoard'
import {
  YourAisDialog,
  type CoverageActions,
} from '@/components/stacks/CoverageControls'
import { ItemDialog } from '@/components/stacks/ItemDialog'
import { Dialog, LiveRegion } from '@/components/stacks/parts'
import { useMediaQuery, type LoadedItem } from '@/components/stacks/useStacks'
import {
  categoryProblemText,
  useWorkCategories,
} from '@/components/stacks/useWorkCategories'
import { WorkOrbit } from '@/components/stacks/WorkOrbit'
import { demoGraph } from '@/components/stacks/graph/demoData'
import { StackGraph } from '@/components/stacks/graph/StackGraph'
import type { GraphData, GraphVariant } from '@/components/stacks/graph/types'
import { cn, primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import { placementOf } from '@/lib/stacks'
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
  type CategoryGroup,
  type WorkCategoriesDoc,
  type WorkItemKey,
} from '@/lib/workCategories'
import type { StacksDoc } from '@/types/stack'

type Layout = 'orbit' | 'board'

/** Mockup switch: ?graph=a|b|c picks a look, &demo uses preview data. */
function readGraph(): { variant: GraphVariant; demo: boolean } | null {
  const query = new URLSearchParams(window.location.search)
  const value = query.get('graph')
  const variant: GraphVariant | null =
    value === 'a'
      ? 'constellation'
      : value === 'b'
        ? 'nebula'
        : value === 'c'
          ? 'map'
          : null
  return variant ? { variant, demo: query.has('demo') } : null
}

const STACK_RGB: Record<string, string> = {
  teal: '79,195,180',
  orange: '245,158,91',
  pink: '242,140,184',
  green: '111,207,134',
  purple: '165,146,255',
  ink: '163,154,143',
}

function readLayout(): Layout {
  const value = new URLSearchParams(window.location.search).get('layout')
  // `list` was the first name of the board.
  return value === 'board' || value === 'list' ? 'board' : 'orbit'
}

function writeLayout(layout: Layout) {
  const url = new URL(window.location.href)
  url.searchParams.delete('view')
  if (layout === 'board') url.searchParams.set('layout', 'board')
  else url.searchParams.delete('layout')
  window.history.replaceState(window.history.state, '', url)
}

/**
 * The Stacks page. Two full-page views of the user's items by category:
 * Orbit (the picture) and Board (columns). Both only show the items; clicking
 * one opens its pop-up, where its category and the AIs that load it are
 * edited. Categories live in their own private document (README section 4,
 * 2026-12-13); AI coverage is changed through `actions` and never touches
 * categories.
 */
export function WorkCategories({
  uid,
  doc,
  items,
  actions,
}: {
  uid: string | null
  doc: StacksDoc
  items: readonly LoadedItem[]
  actions: CoverageActions
}) {
  const categories = useWorkCategories(uid)
  const [layout, setLayout] = useState<Layout>(readLayout)
  const [open, setOpen] = useState<WorkItemKey | null>(null)
  const [managing, setManaging] = useState<string | 'new' | null>(null)
  const [showAis, setShowAis] = useState(false)
  const [orbitGroup, setOrbitGroup] = useState('all')
  const wide = useMediaQuery('(min-width: 768px)')
  const [announcement, setAnnouncement] = useState('')
  const [graph] = useState(readGraph)
  const [demo, setDemo] = useState<GraphData | null>(() =>
    graph?.demo ? demoGraph() : null,
  )

  const ready =
    categories.state.status === 'ready' ? categories.state.doc : null
  const byKey = useMemo(
    () => new Map(items.map((item) => [workItemKey(item.kind, item.id), item])),
    [items],
  )
  const groups: CategoryGroup[] = useMemo(() => {
    if (!ready) return []
    const grouped = groupItems(ready, items)
    // Unsorted is always there, so an item can be dropped back on it.
    return grouped.some((group) => group.id === UNSORTED)
      ? grouped
      : [...grouped, { id: UNSORTED, name: 'Unsorted', keys: [] }]
  }, [ready, items])
  const total = byKey.size
  const realGraph: GraphData = useMemo(
    () => ({
      categories: groups.map((group) => ({ id: group.id, name: group.name })),
      items: groups.flatMap((group) =>
        group.keys.flatMap((key) => {
          const item = byKey.get(key)
          return item
            ? [
                {
                  key,
                  name: item.name,
                  kind: item.kind,
                  category: group.id,
                  ais: placementOf(doc, key)?.stacks ?? [],
                },
              ]
            : []
        }),
      ),
      ais: doc.stacks.map((stack) => ({
        id: stack.id,
        name: stack.name,
        color: STACK_RGB[stack.color] ?? STACK_RGB.ink,
      })),
    }),
    [groups, byKey, doc],
  )
  const stackNames = (key: WorkItemKey): string[] =>
    (placementOf(doc, key)?.stacks ?? [])
      .map((id) => doc.stacks.find((stack) => stack.id === id)?.name)
      .filter((name): name is string => !!name)
  const nameOfGroup = (id: string) =>
    id === UNSORTED
      ? 'Unsorted'
      : (ready?.categories.find((entry) => entry.id === id)?.name ?? '')

  async function moveItem(key: WorkItemKey, target: string) {
    const ok = await categories.change((current) =>
      moveToCategory(current, key, target, new Date()),
    )
    if (ok)
      setAnnouncement(
        `Moved ${byKey.get(key)?.name ?? key} to ${nameOfGroup(target)}.`,
      )
  }

  function pickLayout(next: Layout) {
    setLayout(next)
    writeLayout(next)
  }

  const openItem = open ? byKey.get(open) : undefined
  const categoryOf = (key: WorkItemKey) => {
    const id = ready?.by_item[key]
    return id && ready?.categories.some((entry) => entry.id === id)
      ? id
      : UNSORTED
  }

  return (
    <main className="w-full flex-1 space-y-4 px-4 pt-6 pb-16 sm:px-6">
      <LiveRegion text={announcement} />
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1
          tabIndex={-1}
          className="text-3xl font-semibold tracking-[-0.02em] text-fg outline-none"
        >
          Stacks
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="View"
            className="inline-flex rounded-full bg-surface p-1"
          >
            {(
              [
                ['orbit', 'Orbit', Orbit],
                ['board', 'Board', LayoutGrid],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={layout === value}
                onClick={() => pickLayout(value)}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg',
                  layout === value
                    ? 'bg-fg text-page'
                    : 'text-fg-muted hover:text-fg',
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setManaging('new')}
            disabled={!ready}
            className={secondaryButtonClass}
          >
            <Plus className="size-4" aria-hidden="true" />
            Category
          </button>
          <button
            type="button"
            onClick={() => setShowAis(true)}
            className={secondaryButtonClass}
          >
            <Layers className="size-4" aria-hidden="true" />
            Your AIs
          </button>
        </div>
      </header>

      {categories.problem && (
        <p role="alert" className="text-sm text-danger-text">
          {categories.problem}
        </p>
      )}
      {categories.state.status === 'loading' && (
        <p role="status" className="text-fg-muted">
          Loading your categories…
        </p>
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
          <p className="text-sm text-fg-muted">
            Your AIs still work: use the Your AIs button.
          </p>
        </div>
      )}

      {graph && (demo || (ready && total > 0)) ? (
        <StackGraph
          variant={graph.variant}
          data={demo ?? realGraph}
          className="h-[calc(100dvh-16rem)] min-h-[460px] sm:h-[calc(100dvh-11.5rem)]"
          onMove={(key, to) => {
            if (demo)
              setDemo({
                ...demo,
                items: demo.items.map((entry) =>
                  entry.key === key ? { ...entry, category: to } : entry,
                ),
              })
            else void moveItem(key as WorkItemKey, to)
          }}
          onOpen={demo ? undefined : (key) => setOpen(key as WorkItemKey)}
        />
      ) : (
        ready &&
        (total === 0 ? (
          <p className="text-fg-muted">
            You have no saved items yet. Save a skill, agent or council from an
            AI chat or the site and it shows up here.
          </p>
        ) : layout === 'orbit' ? (
          <WorkOrbit
            groups={groups}
            byKey={byKey}
            total={total}
            stackNames={stackNames}
            selectedItem={null}
            selectedGroup={orbitGroup}
            phone={!wide}
            onItem={setOpen}
            onGroup={(id) => {
              setOrbitGroup(id)
              pickLayout('board')
            }}
            onAll={() => pickLayout('board')}
            onDropItem={(key, id) => void moveItem(key, id)}
          />
        ) : (
          <CategoryBoard
            groups={groups}
            byKey={byKey}
            stackNames={stackNames}
            onOpen={setOpen}
            onMove={(key, id) => void moveItem(key, id)}
            onManage={setManaging}
          />
        ))
      )}

      {openItem && ready && open && (
        <ItemDialog
          item={openItem}
          doc={doc}
          categories={ready.categories}
          categoryId={categoryOf(open)}
          onCategory={(id) => void moveItem(open, id)}
          actions={actions}
          onClose={() => setOpen(null)}
        />
      )}
      {managing && ready && (
        <CategoryDialog
          id={managing}
          onClose={() => setManaging(null)}
          doc={ready}
          change={categories.change}
          announce={setAnnouncement}
          count={
            groups.find((group) => group.id === managing)?.keys.length ?? 0
          }
        />
      )}
      {showAis && (
        <YourAisDialog
          doc={doc}
          items={items}
          actions={actions}
          onClose={() => setShowAis(false)}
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
  change,
  announce,
  onClose,
}: {
  id: string | 'new'
  doc: WorkCategoriesDoc
  count: number
  change: ReturnType<typeof useWorkCategories>['change']
  announce: (text: string) => void
  onClose: () => void
}) {
  const current = doc.categories.find((entry) => entry.id === id)
  const [name, setName] = useState(current?.name ?? '')
  const [error, setError] = useState('')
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
      announce(
        current ? 'Category renamed.' : `Created category ${name.trim()}.`,
      )
      onClose()
    }
  }

  async function remove() {
    if (!current) return
    const ok = await change((latest) =>
      deleteCategory(latest, current.id, new Date()),
    )
    if (ok) {
      announce('Category deleted. Its items are now Unsorted.')
      onClose()
    }
  }

  return (
    <Dialog
      title={current ? 'Edit category' : 'New category'}
      onClose={onClose}
      size="sm"
      footer={
        confirming ? (
          <>
            <p className="mr-auto text-sm text-fg">
              Delete {current?.name}? Its {count}{' '}
              {count === 1 ? 'item goes' : 'items go'} back to Unsorted.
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
            >
              Delete category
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
              {current ? 'Save name' : 'Add category'}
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
