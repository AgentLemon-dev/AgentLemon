import { Pencil } from 'lucide-react'
import { useState, type DragEvent } from 'react'
import type { LoadedItem } from '@/components/stacks/useStacks'
import { cn } from '@/components/ui'
import {
  UNSORTED,
  type CategoryGroup,
  type WorkItemKey,
} from '@/lib/workCategories'

export const ITEM_DRAG = 'application/x-agentlemon-item'

export function hasItemDrag(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes(ITEM_DRAG)
}

/**
 * The board: one column per category, always ending with Unsorted. Drag a
 * card to another column to move it; clicking a card opens its pop-up, which
 * does the same with a menu (keyboard and touch).
 */
export function CategoryBoard({
  groups,
  byKey,
  stackNames,
  onOpen,
  onMove,
  onManage,
}: {
  groups: readonly CategoryGroup[]
  byKey: ReadonlyMap<WorkItemKey, LoadedItem>
  stackNames: (key: WorkItemKey) => string[]
  onOpen: (key: WorkItemKey) => void
  onMove: (key: WorkItemKey, groupId: string) => void
  onManage: (groupId: string) => void
}) {
  const [over, setOver] = useState<string | null>(null)
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-flow-col lg:auto-cols-[minmax(260px,1fr)] lg:grid-cols-none lg:overflow-x-auto lg:pb-2">
      {groups.map((group) => (
        <section
          key={group.id}
          aria-label={`${group.name}, ${group.keys.length} items`}
          onDragOver={(event) => {
            if (!hasItemDrag(event)) return
            event.preventDefault()
            setOver(group.id)
          }}
          onDragLeave={() =>
            setOver((current) => (current === group.id ? null : current))
          }
          onDrop={(event) => {
            const key = event.dataTransfer.getData(ITEM_DRAG) as WorkItemKey
            setOver(null)
            if (!key || !byKey.has(key)) return
            event.preventDefault()
            if (!group.keys.includes(key)) onMove(key, group.id)
          }}
          className={cn(
            'flex min-h-48 flex-col rounded-3xl border bg-surface p-3 transition-colors',
            over === group.id ? 'border-fg bg-surface-raised' : 'border-border',
          )}
        >
          <header className="mb-2 flex items-center justify-between gap-2 px-1">
            <h2 className="min-w-0 truncate font-semibold text-fg">
              {group.name}{' '}
              <span className="font-normal text-fg-muted">
                {group.keys.length}
              </span>
            </h2>
            {group.id !== UNSORTED && (
              <button
                type="button"
                onClick={() => onManage(group.id)}
                aria-label={`Edit category ${group.name}`}
                className="grid size-11 shrink-0 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg"
              >
                <Pencil className="size-4" aria-hidden="true" />
              </button>
            )}
          </header>
          <ul className="space-y-2">
            {group.keys.map((key) => {
              const item = byKey.get(key)
              if (!item) return null
              const covering = stackNames(key)
              return (
                <li key={key}>
                  <button
                    type="button"
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData(ITEM_DRAG, key)
                      event.dataTransfer.effectAllowed = 'move'
                    }}
                    onClick={() => onOpen(key)}
                    className="min-h-11 w-full cursor-grab rounded-2xl border border-border bg-page px-3 py-2 text-left hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
                  >
                    <span className="block font-medium break-words text-fg">
                      {item.name}
                    </span>
                    <span className="block text-sm text-fg-muted">
                      <span className="capitalize">{item.kind}</span>
                      {' · '}
                      {covering.join(', ') || 'On the bench'}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {group.keys.length === 0 && (
            <p className="px-1 py-4 text-sm text-fg-muted">
              Drag an item here.
            </p>
          )}
        </section>
      ))}
    </div>
  )
}
