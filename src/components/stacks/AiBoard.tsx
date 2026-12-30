import { useCopyUpdates } from '@/components/nav/CopyUpdates'
import { Plus, Route, Settings, X } from 'lucide-react'
import { useState, type DragEvent } from 'react'
import type { CoverageActions } from '@/components/stacks/CoverageControls'
import { StackShareSwitch } from '@/components/stacks/StackShareSwitch'
import {
  KIND_COLOR,
  relativeTime,
  StackTile,
  stackColor,
} from '@/components/stacks/parts'
import type { LoadedItem } from '@/components/stacks/useStacks'
import { cn, secondaryButtonClass } from '@/components/ui'
import { BENCH_LABEL, MAX_STACKS, placementOf } from '@/lib/stacks'
import { Link } from '@/router/Router'
import type { ItemKey, StacksDoc } from '@/types/stack'

export const ITEM_DRAG = 'application/x-agentlemon-item'
const BENCH = 'bench'

function hasItemDrag(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes(ITEM_DRAG)
}

/**
 * Your AIs (README section 4, 2026-12-16): one column per AI and one for the
 * bench, in the style of the old category board. Dragging a card to another
 * AI moves it there; holding Alt (Option) adds it there too. Clicking a card
 * opens its pop-up, which has a checkbox per AI for keyboard and touch.
 * Changing coverage never changes an item's category.
 */
export function AiBoard({
  doc,
  items,
  categoryOf,
  actions,
  onOpen,
}: {
  doc: StacksDoc
  items: readonly LoadedItem[]
  /** Category name for a card. */
  categoryOf: (key: ItemKey) => string
  actions: CoverageActions
  onOpen: (key: ItemKey) => void
}) {
  const [over, setOver] = useState<string | null>(null)
  const [now] = useState(() => Date.now())
  const { updates } = useCopyUpdates()
  const changed = new Set<string>(
    updates.flatMap((update) => update.parts.map((part) => part.key)),
  )
  const keyOf = (item: LoadedItem) => `${item.kind}:${item.id}` as ItemKey
  const loadedBy = (key: ItemKey) => placementOf(doc, key)?.stacks ?? []
  const columns = [
    ...doc.stacks.map((stack) => ({
      id: stack.id,
      stack,
      items: items.filter((item) => loadedBy(keyOf(item)).includes(stack.id)),
    })),
    {
      id: BENCH,
      stack: null,
      items: items.filter((item) => loadedBy(keyOf(item)).length === 0),
    },
  ]

  function drop(event: DragEvent, target: string) {
    setOver(null)
    const raw = event.dataTransfer.getData(ITEM_DRAG)
    if (!raw) return
    event.preventDefault()
    const { key, from } = JSON.parse(raw) as { key: ItemKey; from: string }
    if (from === target) return
    const also = event.altKey
    if (target !== BENCH) actions.setCovered(key, target, true)
    if (target === BENCH) {
      for (const id of loadedBy(key)) actions.setCovered(key, id, false)
    } else if (from !== BENCH && !also) {
      actions.setCovered(key, from, false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">
          <span className="sm:hidden">
            Swipe to see each AI. Press Move on an item to send it to an AI or
            add it to a second one.
          </span>
          <span className="hidden sm:inline">
            Press Move on any item to send it to an AI or add it to a second
            one. On a computer you can also drag a card (hold Alt or Option to
            add it there too).
          </span>
        </p>
        <div className="flex flex-wrap gap-2">
          {doc.stacks.length < MAX_STACKS && (
            <button
              type="button"
              onClick={actions.newStack}
              className={secondaryButtonClass}
            >
              <Plus className="size-4" aria-hidden="true" />
              New stack
            </button>
          )}
          <button
            type="button"
            onClick={actions.rules}
            className={secondaryButtonClass}
          >
            <Route className="size-4" aria-hidden="true" />
            Routing rules
          </button>
        </div>
      </div>
      <div className="-mx-4 flex snap-x snap-mandatory items-start gap-3 scroll-px-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:snap-none sm:grid-flow-col sm:auto-cols-[minmax(260px,1fr)] sm:items-stretch sm:gap-4 sm:px-0">
        {columns.map((column) => {
          const name = column.stack?.name ?? BENCH_LABEL
          return (
            <section
              key={column.id}
              aria-label={`${name}, ${column.items.length} items`}
              onDragOver={(event) => {
                if (!hasItemDrag(event)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = event.altKey ? 'copy' : 'move'
                setOver(column.id)
              }}
              onDragLeave={() =>
                setOver((current) => (current === column.id ? null : current))
              }
              onDrop={(event) => drop(event, column.id)}
              className={cn(
                'flex min-h-56 w-[85vw] max-w-sm shrink-0 snap-start flex-col rounded-3xl border bg-surface p-3 transition-colors sm:w-auto sm:max-w-none',
                over === column.id
                  ? 'border-fg bg-surface-raised'
                  : 'border-border',
                !column.stack && 'border-dashed',
              )}
            >
              <header className="mb-3 space-y-2 px-1">
                <div className="flex items-center gap-3">
                  {column.stack ? (
                    <StackTile stack={column.stack} />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="grid size-10 shrink-0 place-items-center border border-dashed border-border text-fg-muted"
                    >
                      ·
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-semibold text-fg">
                      {name}{' '}
                      <span className="font-normal text-fg-muted">
                        {column.items.length}
                      </span>
                    </h2>
                    <p className="text-xs text-fg-muted">
                      {column.stack
                        ? column.stack.last_read_at
                          ? `Checked in ${relativeTime(column.stack.last_read_at, now)}`
                          : 'Not checked in yet'
                        : 'No AI uses these'}
                    </p>
                  </div>
                  {column.stack && (
                    <Link
                      to={`/stacks/${column.stack.id}`}
                      aria-label={`${name} settings`}
                      className="grid size-11 shrink-0 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg"
                    >
                      <Settings className="size-4" aria-hidden="true" />
                    </Link>
                  )}
                </div>
                {column.stack && (
                  <StackShareSwitch
                    stack={column.stack}
                    items={items}
                    sharing={actions.sharing}
                    compact
                  />
                )}
              </header>
              <ul className="space-y-2">
                {column.items.map((item) => {
                  const key = keyOf(item)
                  const others = loadedBy(key)
                    .filter((id) => id !== column.id)
                    .map((id) => doc.stacks.find((s) => s.id === id))
                    .filter((s) => s !== undefined)
                  return (
                    <li key={key} className="flex items-center gap-2">
                      <div className="relative min-w-0 flex-1">
                        <button
                          type="button"
                          draggable
                          onDragStart={(event) => {
                            event.dataTransfer.setData(
                              ITEM_DRAG,
                              JSON.stringify({ key, from: column.id }),
                            )
                            event.dataTransfer.effectAllowed = 'copyMove'
                          }}
                          onClick={() => onOpen(key)}
                          className="min-h-11 w-full cursor-grab rounded-2xl border border-border bg-page py-2 pr-11 pl-3 text-left hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
                        >
                          <span className="flex items-center gap-2 font-medium break-words text-fg">
                            <i
                              aria-hidden="true"
                              className="block size-2.5 shrink-0"
                              style={{ background: KIND_COLOR[item.kind] }}
                            />
                            {item.name}
                          </span>
                          <span className="flex items-center gap-1.5 text-sm text-fg-muted">
                            <span className="min-w-0 truncate">
                              <span className="capitalize">{item.kind}</span>
                              {item.bookmark && ' · Bookmark'}
                              {changed.has(key) && (
                                <b className="text-fg"> · Update</b>
                              )}
                              {' · '}
                              {categoryOf(key)}
                            </span>
                            {others.length > 0 && (
                              <span
                                className="ml-auto flex shrink-0 items-center gap-1"
                                title={`Also in ${others.map((s) => s.name).join(', ')}`}
                              >
                                <span className="sr-only">
                                  {`, also in ${others.map((s) => s.name).join(', ')}`}
                                </span>
                                {others.map((s) => (
                                  <i
                                    key={s.id}
                                    aria-hidden="true"
                                    className="block size-2"
                                    style={{ background: stackColor(s.color) }}
                                  />
                                ))}
                              </span>
                            )}
                          </span>
                        </button>
                        {column.stack && (
                          <button
                            type="button"
                            aria-label={`Stop loading ${item.name} in ${name}`}
                            onClick={() =>
                              actions.setCovered(key, column.id, false)
                            }
                            className="absolute top-1 right-1 grid size-9 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg"
                          >
                            <X className="size-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Move ${item.name}`}
                        onClick={() => onOpen(key)}
                        className={cn(
                          secondaryButtonClass,
                          'h-11 shrink-0 px-4 text-sm',
                        )}
                      >
                        Move
                      </button>
                    </li>
                  )
                })}
              </ul>
              {column.items.length === 0 && (
                <p className="px-1 py-4 text-sm text-fg-muted">
                  {column.stack
                    ? `Nothing here yet. Press Move on an item to send it to ${name}.`
                    : 'Every item is in an AI.'}
                </p>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
