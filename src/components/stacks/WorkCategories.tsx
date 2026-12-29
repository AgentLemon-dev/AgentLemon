import { Bot, Orbit, Pencil, Plus, Tags, Trash2, Waypoints } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { AiBoard } from '@/components/stacks/AiBoard'
import type { CoverageActions } from '@/components/stacks/CoverageControls'
import { ItemDialog } from '@/components/stacks/ItemDialog'
import { Dialog, LiveRegion } from '@/components/stacks/parts'
import type { LoadedItem } from '@/components/stacks/useStacks'
import {
  categoryProblemText,
  useWorkCategories,
} from '@/components/stacks/useWorkCategories'
import { StackGraph } from '@/components/stacks/graph/StackGraph'
import type { GraphData } from '@/components/stacks/graph/types'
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
import type { ItemKey, StacksDoc } from '@/types/stack'

type Layout = 'constellation' | 'map' | 'ais'

function readLayout(): Layout {
  const query = new URLSearchParams(window.location.search)
  const value = query.get('layout') ?? query.get('view')
  if (value === 'map') return 'map'
  // The category board is gone (README section 4, 2026-12-16); its old links
  // land on Your AIs, the board that replaced it.
  if (value === 'ais' || value === 'board' || value === 'list') return 'ais'
  return 'constellation'
}

function writeLayout(layout: Layout) {
  const url = new URL(window.location.href)
  url.searchParams.delete('view')
  if (layout === 'constellation') url.searchParams.delete('layout')
  else url.searchParams.set('layout', layout)
  window.history.replaceState(window.history.state, '', url)
}

/** An AI's color for the graph, from its stack color token. */
function stackRgb(color: string): string {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(`--st-c-${color}`)
    .trim()
  // parseColor turns an empty value into a neutral grey.
  return value
}

/**
 * The Stacks page: three views (README section 4, 2026-12-16). Constellation
 * and Map draw the user's items by category; Your AIs is a board with one
 * column per AI. Clicking an item opens its pop-up, where its category and
 * the AIs that load it are edited. Categories live in their own private
 * document (README section 4, 2026-12-13); AI coverage is changed through
 * `actions` and never touches categories.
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
  const [listing, setListing] = useState(false)
  const [announcement, setAnnouncement] = useState('')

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
      : [...grouped, { id: UNSORTED, name: 'No category', keys: [] }]
  }, [ready, items])
  const total = byKey.size
  const graphData: GraphData = useMemo(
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
        color: stackRgb(stack.color),
      })),
    }),
    [groups, byKey, doc],
  )
  const nameOfGroup = (id: string) =>
    id === UNSORTED
      ? 'No category'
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
                ['constellation', 'Constellation', Orbit],
                ['map', 'Map', Waypoints],
                ['ais', 'Your AIs', Bot],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={layout === value}
                onClick={() => pickLayout(value)}
                className={cn(
                  'inline-flex h-9 items-center gap-1.5 rounded-full px-3 sm:px-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg',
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
            onClick={() => setListing(true)}
            disabled={!ready}
            className={secondaryButtonClass}
          >
            <Tags className="size-4" aria-hidden="true" />
            Categories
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
            Your AIs still work: open the Your AIs view.
          </p>
        </div>
      )}

      {layout === 'ais' ? (
        <AiBoard
          doc={doc}
          items={items}
          categoryOf={(key: ItemKey) => nameOfGroup(categoryOf(key))}
          actions={actions}
          onOpen={setOpen}
        />
      ) : (
        ready &&
        (total === 0 ? (
          <p className="text-fg-muted">
            You have no items yet. Save one from an AI chat, or open a public
            skill, agent or council and choose Make my version. It shows up
            here.
          </p>
        ) : (
          <StackGraph
            key={layout}
            variant={layout}
            data={graphData}
            openKey={open}
            className="h-[calc(100dvh-16rem)] min-h-[460px] sm:h-[calc(100dvh-11.5rem)]"
            onMove={(key, to) => void moveItem(key as WorkItemKey, to)}
            onOpen={(key) => setOpen(key as WorkItemKey)}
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
      {listing && ready && (
        <CategoryList
          doc={ready}
          groups={groups}
          onPick={(id) => {
            setListing(false)
            setManaging(id)
          }}
          onClose={() => setListing(false)}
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
    </main>
  )
}

/** Every category with its count: pick one to rename or delete, or add one. */
function CategoryList({
  doc,
  groups,
  onPick,
  onClose,
}: {
  doc: WorkCategoriesDoc
  groups: readonly CategoryGroup[]
  onPick: (id: string | 'new') => void
  onClose: () => void
}) {
  const count = (id: string) =>
    groups.find((group) => group.id === id)?.keys.length ?? 0
  return (
    <Dialog
      title="Categories"
      caption="Group your items by the work they belong to. Drag an item onto a category in Constellation or Map to move it."
      onClose={onClose}
      size="sm"
      footer={
        <button
          type="button"
          onClick={() => onPick('new')}
          disabled={doc.categories.length >= MAX_CATEGORIES}
          className={primaryButtonClass}
        >
          <Plus className="size-4" aria-hidden="true" />
          New category
        </button>
      }
    >
      {doc.categories.length === 0 ? (
        <p className="text-sm text-fg-muted">No categories yet.</p>
      ) : (
        <ul className="divide-y divide-border">
          {doc.categories.map((category) => (
            <li
              key={category.id}
              className="flex items-center justify-between gap-3 py-2"
            >
              <span className="min-w-0 break-words text-fg">
                {category.name}{' '}
                <span className="text-fg-muted">{count(category.id)}</span>
              </span>
              <button
                type="button"
                onClick={() => onPick(category.id)}
                aria-label={`Edit category ${category.name}`}
                className="grid size-11 shrink-0 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg"
              >
                <Pencil className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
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
      announce('Category deleted. Its items are now in No category.')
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
              {count === 1 ? 'item goes' : 'items go'} back to No category.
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
