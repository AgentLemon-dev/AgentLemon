import {
  ArrowLeft,
  Check,
  List,
  Orbit,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { useId, useMemo, useRef, useState } from 'react'
import { LiveRegion } from '@/components/stacks/parts'
import { WorkOrbit } from '@/components/stacks/WorkOrbit'
import { useMediaQuery } from '@/components/stacks/useStacks'
import { categoryProblemText } from '@/components/stacks/useWorkCategories'
import type { LoadedItem } from '@/components/stacks/useStacks'
import { useWorkCategories } from '@/components/stacks/useWorkCategories'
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
  type WorkItemKey,
} from '@/lib/workCategories'
import type { StacksDoc } from '@/types/stack'

const ALL = 'all'

function readLayout(): 'orbit' | 'list' {
  return new URLSearchParams(window.location.search).get('layout') === 'list'
    ? 'list'
    : 'orbit'
}

function writeLayout(layout: 'orbit' | 'list') {
  const url = new URL(window.location.href)
  if (layout === 'list') url.searchParams.set('layout', 'list')
  else url.searchParams.delete('layout')
  window.history.replaceState(window.history.state, '', url)
}

/**
 * By category: the user's own items grouped by the work they belong to.
 * It only reads AI coverage (stack names on each row) and never writes it.
 * Categories live in their own private document (README section 4,
 * 2026-12-13). Opt-in at `?view=categories`.
 */
export function WorkCategories({
  uid,
  doc,
  items,
  onBack,
}: {
  uid: string | null
  doc: StacksDoc
  items: readonly LoadedItem[]
  onBack: () => void
}) {
  const categories = useWorkCategories(uid)
  const [layout, setLayout] = useState<'orbit' | 'list'>(readLayout)
  const [selected, setSelected] = useState(ALL)
  const [selectedItem, setSelectedItem] = useState<WorkItemKey | null>(null)
  const wide = useMediaQuery('(min-width: 768px)')
  const [announcement, setAnnouncement] = useState('')
  const [adding, setAdding] = useState('')
  const [addError, setAddError] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const [renameError, setRenameError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const addInput = useRef<HTMLInputElement>(null)
  const listId = useId()

  const ready =
    categories.state.status === 'ready' ? categories.state.doc : null
  const groups = useMemo(
    () => (ready ? groupItems(ready, items) : []),
    [ready, items],
  )
  const byKey = useMemo(
    () => new Map(items.map((item) => [workItemKey(item.kind, item.id), item])),
    [items],
  )
  const total = byKey.size
  const group = groups.find((entry) => entry.id === selected)
  const shown: WorkItemKey[] =
    selected === ALL ? [...byKey.keys()] : (group?.keys ?? [])
  const shownGroup = selected === ALL || group ? selected : ALL
  const stackNames = (key: WorkItemKey): string[] => {
    const placement = placementOf(doc, key)
    if (!placement) return []
    return placement.stacks
      .map((id) => doc.stacks.find((stack) => stack.id === id)?.name)
      .filter((name): name is string => !!name)
  }

  async function create() {
    if (!ready) return
    const problem = categoryNameProblem(ready, adding)
    if (problem) return setAddError(categoryProblemText(problem))
    if (ready.categories.length >= MAX_CATEGORIES)
      return setAddError(categoryProblemText('limit'))
    setAddError('')
    const name = adding
    const ok = await categories.change((current) =>
      addCategory(current, name, new Date()),
    )
    if (ok) {
      setAdding('')
      setAnnouncement(`Created category ${name.trim()}.`)
      addInput.current?.focus()
    }
  }

  async function moveItem(key: WorkItemKey, target: string) {
    const label =
      target === UNSORTED
        ? 'Unsorted'
        : (ready?.categories.find((entry) => entry.id === target)?.name ?? '')
    const ok = await categories.change((current) =>
      moveToCategory(current, key, target, new Date()),
    )
    if (ok) setAnnouncement(`Moved ${byKey.get(key)?.name ?? key} to ${label}.`)
  }

  async function rename() {
    if (!ready || !renaming) return
    const problem = categoryNameProblem(ready, renameText, renaming)
    if (problem) return setRenameError(categoryProblemText(problem))
    const id = renaming
    const ok = await categories.change((current) =>
      renameCategory(current, id, renameText, new Date()),
    )
    if (ok) {
      setRenaming(null)
      setRenameError('')
      setAnnouncement('Category renamed.')
    }
  }

  async function remove() {
    const id = selected
    const ok = await categories.change((current) =>
      deleteCategory(current, id, new Date()),
    )
    if (ok) {
      setConfirmDelete(false)
      setSelected(ALL)
      setAnnouncement('Category deleted. Its items are now Unsorted.')
    }
  }

  const emptyText = (
    <p className="text-fg-muted">
      You have no saved items yet. Save a skill, agent or council from an AI
      chat or the site and it shows up here.
    </p>
  )

  const hubClass = (on: boolean) =>
    cn(
      'flex min-h-11 flex-col items-start rounded-2xl border px-4 py-3 text-left transition-colors',
      on
        ? 'border-fg bg-surface-raised'
        : 'border-border bg-surface hover:bg-surface-raised',
    )

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 pt-10 pb-24 sm:px-6 sm:pt-14">
      <LiveRegion text={announcement} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Your work</p>
          <h1
            tabIndex={-1}
            className="mt-1 text-4xl font-semibold tracking-[-0.02em] text-fg outline-none"
          >
            Stacks by category
          </h1>
          <p className="mt-2 max-w-xl text-fg-muted">
            Group your skills, agents and councils by the work they belong to.
            Categories are private and never change which AI covers an item.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="View"
            className="inline-flex rounded-full bg-surface p-1"
          >
            {(
              [
                ['orbit', 'Orbit', Orbit],
                ['list', 'List', List],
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
            onClick={onBack}
            className={secondaryButtonClass}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            AI coverage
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
            AI coverage still works. Use the button above.
          </p>
        </div>
      )}

      {ready && (
        <>
          {layout === 'orbit' ? (
            <>
              {total > 0 && (
                <WorkOrbit
                  groups={groups}
                  byKey={byKey}
                  total={total}
                  stackNames={stackNames}
                  selectedItem={selectedItem}
                  selectedGroup={shownGroup}
                  phone={!wide}
                  onItem={(key) => {
                    setSelectedItem(key)
                    setAnnouncement(`${byKey.get(key)?.name ?? key} selected.`)
                  }}
                  onGroup={(id) => {
                    setLayout('list')
                    writeLayout('list')
                    setSelected(id)
                    setSelectedItem(null)
                    setRenaming(null)
                    setConfirmDelete(false)
                  }}
                  onAll={() => {
                    setSelected(ALL)
                    setSelectedItem(null)
                  }}
                />
              )}
              {selectedItem && byKey.get(selectedItem) && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-medium break-words text-fg">
                      {byKey.get(selectedItem)?.name}
                    </p>
                    <p className="text-sm text-fg-muted">
                      <span className="capitalize">
                        {byKey.get(selectedItem)?.kind}
                      </span>
                      {' · '}
                      {stackNames(selectedItem).join(', ') ||
                        'On the bench (no AI covers it)'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-2 text-sm text-fg-muted">
                      <span>Move to category</span>
                      <select
                        value={
                          ready.categories.some(
                            (entry) => entry.id === ready.by_item[selectedItem],
                          )
                            ? ready.by_item[selectedItem]
                            : UNSORTED
                        }
                        onChange={(event) =>
                          void moveItem(selectedItem, event.target.value)
                        }
                        className="min-h-11 rounded-xl border border-border bg-surface px-2 text-fg"
                      >
                        <option value={UNSORTED}>Unsorted</option>
                        {ready.categories.map((entry) => (
                          <option key={entry.id} value={entry.id}>
                            {entry.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      aria-label="Clear selection"
                      onClick={() => setSelectedItem(null)}
                      className={secondaryButtonClass}
                    >
                      <X className="size-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
              {total === 0 && emptyText}
            </>
          ) : (
            <>
              <nav aria-label="Categories">
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  <li>
                    <button
                      type="button"
                      aria-pressed={shownGroup === ALL}
                      onClick={() => setSelected(ALL)}
                      className={cn(hubClass(shownGroup === ALL), 'w-full')}
                    >
                      <span className="font-medium text-fg">My Workspace</span>
                      <span className="text-sm text-fg-muted">
                        {total} {total === 1 ? 'item' : 'items'}
                      </span>
                    </button>
                  </li>
                  {groups.map((entry) => (
                    <li key={entry.id}>
                      <button
                        type="button"
                        aria-pressed={shownGroup === entry.id}
                        onClick={() => {
                          setSelected(entry.id)
                          setRenaming(null)
                          setConfirmDelete(false)
                        }}
                        className={cn(
                          hubClass(shownGroup === entry.id),
                          'w-full',
                        )}
                      >
                        <span className="font-medium break-words text-fg">
                          {entry.name}
                        </span>
                        <span className="text-sm text-fg-muted">
                          {entry.keys.length}{' '}
                          {entry.keys.length === 1 ? 'item' : 'items'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
            </>
          )}
          <form
            className="flex flex-wrap items-start gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void create()
            }}
          >
            <div>
              <label htmlFor={`${listId}-new`} className="sr-only">
                New category name
              </label>
              <input
                id={`${listId}-new`}
                ref={addInput}
                value={adding}
                maxLength={MAX_CATEGORY_NAME + 10}
                onChange={(event) => {
                  setAdding(event.target.value)
                  setAddError('')
                }}
                placeholder="New category"
                aria-invalid={!!addError}
                aria-describedby={addError ? `${listId}-new-error` : undefined}
                className="min-h-11 rounded-xl border border-border bg-surface px-3 text-fg"
              />
              {addError && (
                <p
                  id={`${listId}-new-error`}
                  role="alert"
                  className="mt-1 text-sm text-danger-text"
                >
                  {addError}
                </p>
              )}
            </div>
            <button type="submit" className={primaryButtonClass}>
              <Plus className="size-4" aria-hidden="true" />
              Add category
            </button>
          </form>

          {layout === 'list' && (
            <>
              {shownGroup !== ALL && shownGroup !== UNSORTED && group && (
                <div className="flex flex-wrap items-center gap-2">
                  {renaming === shownGroup ? (
                    <form
                      className="flex flex-wrap items-start gap-2"
                      onSubmit={(event) => {
                        event.preventDefault()
                        void rename()
                      }}
                    >
                      <div>
                        <label htmlFor={`${listId}-rename`} className="sr-only">
                          Category name
                        </label>
                        <input
                          id={`${listId}-rename`}
                          value={renameText}
                          autoFocus
                          onChange={(event) => {
                            setRenameText(event.target.value)
                            setRenameError('')
                          }}
                          aria-invalid={!!renameError}
                          className="min-h-11 rounded-xl border border-border bg-surface px-3 text-fg"
                        />
                        {renameError && (
                          <p
                            role="alert"
                            className="mt-1 text-sm text-danger-text"
                          >
                            {renameError}
                          </p>
                        )}
                      </div>
                      <button type="submit" className={primaryButtonClass}>
                        <Check className="size-4" aria-hidden="true" />
                        Save name
                      </button>
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => setRenaming(null)}
                      >
                        <X className="size-4" aria-hidden="true" />
                        Cancel
                      </button>
                    </form>
                  ) : confirmDelete ? (
                    <>
                      <p className="text-sm text-fg">
                        Delete {group.name}? Its {group.keys.length}{' '}
                        {group.keys.length === 1 ? 'item goes' : 'items go'}{' '}
                        back to Unsorted. Nothing else changes.
                      </p>
                      <button
                        type="button"
                        className={primaryButtonClass}
                        onClick={() => void remove()}
                      >
                        Delete category
                      </button>
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => setConfirmDelete(false)}
                      >
                        Keep it
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => {
                          setRenaming(shownGroup)
                          setRenameText(group.name)
                          setRenameError('')
                        }}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                        Rename
                      </button>
                      <button
                        type="button"
                        className={secondaryButtonClass}
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                        Delete
                      </button>
                    </>
                  )}
                </div>
              )}

              {total === 0 ? (
                <p className="text-fg-muted">
                  You have no saved items yet. Save a skill, agent or council
                  from an AI chat or the site and it shows up here.
                </p>
              ) : shown.length === 0 ? (
                <p className="text-fg-muted">
                  Nothing here yet.{' '}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => setSelected(ALL)}
                  >
                    See all items
                  </button>
                </p>
              ) : (
                <ul className="divide-y divide-border rounded-2xl border border-border">
                  {shown.map((key) => {
                    const item = byKey.get(key)
                    if (!item) return null
                    const current = ready.by_item[key]
                    const known = ready.categories.some(
                      (entry) => entry.id === current,
                    )
                    const covering = stackNames(key)
                    return (
                      <li
                        key={key}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="font-medium break-words text-fg">
                            {item.name}
                          </p>
                          <p className="text-sm text-fg-muted">
                            <span className="capitalize">{item.kind}</span>
                            {' · '}
                            {covering.length
                              ? covering.join(', ')
                              : 'On the bench (no AI covers it)'}
                          </p>
                        </div>
                        <label className="flex items-center gap-2 text-sm text-fg-muted">
                          <span>Category</span>
                          <select
                            value={known ? current : UNSORTED}
                            onChange={(event) =>
                              void moveItem(key, event.target.value)
                            }
                            aria-label={`Category for ${item.name}`}
                            className="min-h-11 rounded-xl border border-border bg-surface px-2 text-fg"
                          >
                            <option value={UNSORTED}>Unsorted</option>
                            {ready.categories.map((entry) => (
                              <option key={entry.id} value={entry.id}>
                                {entry.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </main>
  )
}
