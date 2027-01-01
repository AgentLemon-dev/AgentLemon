import { Pencil, Plus } from 'lucide-react'
import { useEffect, useState, type DragEvent } from 'react'
import { useCopyUpdates } from '@/components/nav/CopyUpdates'
import { KIND_COLOR, stackColor } from './parts'
import { StackShareSwitch } from './StackShareSwitch'
import type { StackSharing } from './usePublicStacks'
import type { LoadedItem } from './useStacks'
import type { WaitingDisplayItem } from './useWaitingItems'
import { cn, secondaryButtonClass } from '@/components/ui'
import {
  UNSORTED,
  type CategoryGroup,
  type WorkItemKey,
} from '@/lib/workCategories'
import type { Stack } from '@/types/stack'

const ITEM_DRAG = 'application/x-agentlemon-item'

export function StackBoard({
  groups,
  items,
  waitingItems,
  ais,
  coverage,
  matches,
  sharing,
  onEdit,
  onOpen,
  onMove,
  onPickMove,
  onShare,
  onHide,
}: {
  groups: readonly CategoryGroup[]
  items: ReadonlyMap<WorkItemKey, LoadedItem>
  waitingItems?: ReadonlyMap<WorkItemKey, WaitingDisplayItem>
  ais: readonly Stack[]
  coverage: (key: WorkItemKey) => readonly string[]
  matches: (key: WorkItemKey) => boolean
  sharing: StackSharing
  onShare: (id: string) => void
  onHide: (keys: readonly WorkItemKey[]) => void
  onEdit: (id: string) => void
  onOpen: (key: WorkItemKey) => void
  onMove: (key: WorkItemKey, target: string) => void
  onPickMove: (key: WorkItemKey) => void
}) {
  const [over, setOver] = useState<string | null>(null)
  const [selected, setSelected] = useState<ReadonlySet<WorkItemKey>>(new Set())
  const unstacked = groups.find(({ id }) => id === UNSORTED)
  const selectedKeys = unstacked?.keys.filter((key) => selected.has(key)) ?? []

  useEffect(() => {
    setSelected((current) => {
      const stillHere = unstacked?.keys.filter((key) => current.has(key)) ?? []
      return stillHere.length === current.size ? current : new Set(stillHere)
    })
  }, [unstacked])

  const { updates } = useCopyUpdates()
  const changed = new Set(
    updates.flatMap((update) => update.parts.map((part) => part.key)),
  )
  function drop(event: DragEvent, target: string) {
    setOver(null)
    const key = event.dataTransfer.getData(ITEM_DRAG) as WorkItemKey
    if (!items.has(key) && !waitingItems?.has(key)) return
    event.preventDefault()
    onMove(key, target)
  }
  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => onEdit('new')}
        className={secondaryButtonClass}
      >
        <Plus className="size-4" aria-hidden="true" /> New stack
      </button>
      <div className="-mx-4 flex snap-x snap-mandatory items-start gap-3 scroll-px-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:snap-none sm:grid-flow-col sm:auto-cols-[minmax(260px,1fr)] sm:items-stretch sm:gap-4 sm:px-0">
        {groups.map((group) => (
          <section
            key={group.id}
            aria-label={group.name}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(ITEM_DRAG)) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              setOver(group.id)
            }}
            onDragLeave={(event) => {
              if (
                !event.currentTarget.contains(
                  event.relatedTarget as Node | null,
                )
              )
                setOver((current) => (current === group.id ? null : current))
            }}
            onDrop={(event) => drop(event, group.id)}
            className={cn(
              'flex min-h-56 w-[85vw] max-w-sm shrink-0 snap-start flex-col rounded-3xl border bg-surface p-3 sm:w-auto sm:max-w-none',
              over === group.id
                ? 'border-fg bg-surface-raised'
                : 'border-border',
              group.id === UNSORTED && 'border-dashed',
            )}
          >
            <header className="mb-3 space-y-2 px-1">
              <div className="flex min-h-11 items-center gap-3">
                <h2 className="min-w-0 flex-1 break-words font-semibold text-fg">
                  {group.name}{' '}
                  <span className="font-normal text-fg-muted">
                    {group.keys.length}
                  </span>
                </h2>
                {group.id !== UNSORTED && (
                  <button
                    type="button"
                    onClick={() => onEdit(group.id)}
                    aria-label={`Edit stack ${group.name}`}
                    className="grid size-11 shrink-0 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg"
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              {group.id !== UNSORTED && (
                <StackShareSwitch
                  stack={group}
                  sharing={sharing}
                  onShare={onShare}
                />
              )}
              {group.id === UNSORTED && group.keys.length > 0 && (
                <div className="flex flex-wrap gap-2 border-t border-line pt-2">
                  <button
                    type="button"
                    className={secondaryButtonClass}
                    onClick={() => onHide(group.keys)}
                  >
                    Hide all
                  </button>
                  {selectedKeys.length > 0 && (
                    <button
                      type="button"
                      className={secondaryButtonClass}
                      onClick={() => onHide(selectedKeys)}
                    >
                      Hide selected ({selectedKeys.length})
                    </button>
                  )}
                </div>
              )}
            </header>
            <ul className="space-y-2">
              {group.keys.map((key) => {
                const item = items.get(key)
                const waiting = waitingItems?.get(key)
                if (!item && !waiting) return null
                const displayName = item?.name ?? waiting!.name
                const displayKind = item?.kind ?? waiting!.kind
                const marks = item
                  ? ais.filter(({ id }) => coverage(key).includes(id))
                  : []
                return (
                  <li
                    key={key}
                    className={cn(
                      'flex items-center gap-1 rounded-2xl border bg-page px-2',
                      waiting ? 'border-dashed border-line' : 'border-border',
                      !matches(key) && 'opacity-40 focus-within:opacity-100',
                    )}
                  >
                    {group.id === UNSORTED && (
                      <label className="grid size-10 shrink-0 cursor-pointer place-items-center">
                        <input
                          type="checkbox"
                          checked={selected.has(key)}
                          aria-label={`Select ${displayName}`}
                          className="size-5 accent-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
                          onChange={(event) => {
                            const checked = event.target.checked
                            setSelected((current) => {
                              const next = new Set(current)
                              if (checked) next.add(key)
                              else next.delete(key)
                              return next
                            })
                          }}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.setData(ITEM_DRAG, key)
                        event.dataTransfer.effectAllowed = 'move'
                      }}
                      onClick={() => onOpen(key)}
                      className="min-h-11 min-w-0 flex-1 cursor-grab rounded-xl px-1 py-2 text-left focus-visible:outline-2 focus-visible:outline-accent-fg"
                    >
                      <span className="flex items-center gap-2 break-words font-medium text-fg">
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0"
                          style={{ background: KIND_COLOR[displayKind] }}
                        />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          {displayName}
                        </span>
                      </span>
                      <span className="text-xs capitalize text-fg-muted">
                        {displayKind}
                        {item && changed.has(key) && ' · Update'}
                        {(waiting ||
                          (item?.visibility === 'public' &&
                            item.reviewStatus === 'pending')) &&
                          ' · Pending verification'}
                      </span>
                      {!waiting && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {marks.length ? (
                            marks.map((ai) => (
                              <span
                                key={ai.id}
                                className="inline-flex items-center gap-1 rounded-full border border-line px-1.5 text-xs text-fg"
                              >
                                <span
                                  aria-hidden="true"
                                  className="size-2 rounded-full"
                                  style={{ background: stackColor(ai.color) }}
                                />
                                {ai.name}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-fg-muted">
                              No AI yet
                            </span>
                          )}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${displayName}`}
                      data-move-key={key}
                      onClick={() => onPickMove(key)}
                      className="min-h-11 shrink-0 rounded-xl px-2 text-sm font-semibold text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent-fg"
                    >
                      Move
                    </button>
                  </li>
                )
              })}
            </ul>
            {!group.keys.length && (
              <p className="px-1 text-sm text-fg-muted">No items</p>
            )}
          </section>
        ))}
      </div>
    </div>
  )
}
