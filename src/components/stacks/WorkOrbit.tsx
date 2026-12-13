import { useEffect, useState } from 'react'
import { ITEM_DRAG, hasItemDrag } from '@/components/stacks/CategoryBoard'
import { cn } from '@/components/ui'
import type { LoadedItem } from '@/components/stacks/useStacks'
import type { CategoryGroup, WorkItemKey } from '@/lib/workCategories'

/**
 * The orbit picture for By category: My Workspace in the middle, categories
 * around it, a few labeled items on each. It is a static drawing: no timers,
 * no animation, no map engine. Every node is a real button, and the full
 * list stays one click away (a hub opens it, "+N more" opens it).
 */

const TINTS = [
  'var(--st-o-pink)',
  'var(--st-o-violet)',
  'var(--st-o-teal)',
  'var(--st-o-sand)',
]
const PREVIEWS = 5
const PER_PAGE = 4
const W = 1100
const H = 560
const CORE = { x: 550, y: 280 }
const HUBS = [
  { x: 294, y: 143 },
  { x: 806, y: 143 },
  { x: 294, y: 410 },
  { x: 806, y: 410 },
]

const KIND_SHAPE: Record<string, string> = {
  agent: 'rotate-45 bg-[var(--st-agent)]',
  skill: 'rounded-full bg-[var(--st-lemon)]',
  council:
    'bg-[var(--st-council)] [clip-path:polygon(25%_0,75%_0,100%_50%,75%_100%,25%_100%,0_50%)]',
}

function slots(count: number, base: number, step: number, radius: number) {
  return Array.from({ length: count }, (_, index) => {
    const angle = base + (index - (count - 1) / 2) * step
    return { dx: Math.cos(angle) * radius, dy: Math.sin(angle) * radius }
  })
}

export function WorkOrbit({
  groups,
  byKey,
  total,
  stackNames,
  selectedItem,
  selectedGroup,
  phone,
  onItem,
  onGroup,
  onAll,
  onDropItem,
}: {
  groups: readonly CategoryGroup[]
  byKey: ReadonlyMap<WorkItemKey, LoadedItem>
  total: number
  stackNames: (key: WorkItemKey) => string[]
  selectedItem: WorkItemKey | null
  selectedGroup: string
  phone: boolean
  onItem: (key: WorkItemKey) => void
  onGroup: (id: string) => void
  onAll: () => void
  /** An item card was dropped on a hub. */
  onDropItem: (key: WorkItemKey, groupId: string) => void
}) {
  const perPage = phone ? 1 : PER_PAGE
  const pages = Math.max(1, Math.ceil(groups.length / perPage))
  const [page, setPage] = useState(0)
  const [over, setOver] = useState<string | null>(null)
  useEffect(() => {
    setPage((current) => Math.min(current, pages - 1))
  }, [pages])
  // Selecting an item from the list brings its hub into view.
  useEffect(() => {
    if (!selectedItem) return
    const at = groups.findIndex((group) => group.keys.includes(selectedItem))
    if (at >= 0) setPage(Math.floor(at / perPage))
  }, [selectedItem, groups, perPage])

  const visible = groups.slice(page * perPage, page * perPage + perPage)
  const width = phone ? 330 : W
  const height = phone ? 380 : H
  const pct = (x: number, y: number) => ({
    left: `${(x / width) * 100}%`,
    top: `${(y / height) * 100}%`,
  })

  const nodes = visible.map((group, index) => {
    const color = TINTS[(page * perPage + index) % TINTS.length]
    const hub = phone ? { x: 165, y: 190 } : HUBS[index]
    const base = phone
      ? -Math.PI / 2
      : Math.atan2(hub.y - CORE.y, hub.x - CORE.x)
    const shown = group.keys.slice(0, PREVIEWS)
    const places = slots(
      shown.length,
      base,
      phone ? 0.95 : 0.9,
      phone ? 118 : 112,
    )
    return { group, color, hub, shown, places }
  })

  return (
    <section
      aria-label="Orbit view"
      className="overflow-hidden rounded-3xl border border-[var(--st-line)] bg-[var(--st-ground)] text-[var(--st-text)]"
    >
      <div
        className="relative mx-auto w-full"
        style={{
          aspectRatio: `${width} / ${height}`,
          // Fit the screen: the picture never needs scrolling to see all hubs.
          maxWidth: `calc((100dvh - 15rem) * ${width / height})`,
        }}
      >
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${width} ${height}`}
          className="absolute inset-0 size-full"
        >
          {nodes.map(({ group, color, hub, shown, places }) => (
            <g key={group.id}>
              {!phone && (
                <path
                  d={`M${CORE.x} ${CORE.y} Q${(CORE.x + hub.x) / 2 + (hub.x > CORE.x ? 60 : -60)} ${hub.y} ${hub.x} ${hub.y}`}
                  fill="none"
                  stroke={color}
                  strokeOpacity=".55"
                  strokeWidth="1.6"
                />
              )}
              <circle
                cx={hub.x}
                cy={hub.y}
                r={phone ? 118 : 112}
                fill="none"
                stroke={color}
                strokeOpacity=".28"
                strokeDasharray="3 5"
              />
              {shown.map((key, at) => (
                <line
                  key={key}
                  x1={hub.x}
                  y1={hub.y}
                  x2={hub.x + places[at].dx}
                  y2={hub.y + places[at].dy}
                  stroke={color}
                  strokeOpacity=".4"
                />
              ))}
            </g>
          ))}
          {!phone &&
            [-36, 0, 36].map((angle) => (
              <ellipse
                key={angle}
                cx={CORE.x}
                cy={CORE.y}
                rx="106"
                ry="36"
                fill="none"
                stroke="var(--st-text)"
                strokeOpacity=".22"
                transform={`rotate(${angle} ${CORE.x} ${CORE.y})`}
              />
            ))}
        </svg>

        {!phone && (
          <button
            type="button"
            onClick={onAll}
            aria-pressed={selectedGroup === 'all'}
            aria-label={`My Workspace, ${total} items`}
            style={pct(CORE.x, CORE.y)}
            className="absolute flex aspect-square w-[9.3%] min-h-[64px] min-w-[64px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full st-o-core outline-offset-4 focus-visible:outline-3 focus-visible:outline-[var(--st-focus)]"
          >
            <span className="text-2xl leading-none font-bold">{total}</span>
            <span className="text-[11px]">items</span>
          </button>
        )}
        {!phone && (
          <span
            style={pct(CORE.x, CORE.y + 74)}
            className="pointer-events-none absolute -translate-x-1/2 rounded-full border border-[var(--st-line)] bg-[var(--st-chip)] px-3 py-1 font-mono text-xs tracking-wider whitespace-nowrap uppercase"
          >
            My Workspace
          </span>
        )}

        {nodes.map(({ group, color, hub, shown, places }) => (
          <div key={group.id}>
            <button
              type="button"
              aria-pressed={selectedGroup === group.id}
              aria-label={`${group.name}, ${group.keys.length} items`}
              onClick={() => onGroup(group.id)}
              onDragOver={(event) => {
                if (!hasItemDrag(event)) return
                event.preventDefault()
                setOver(group.id)
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(event) => {
                const key = event.dataTransfer.getData(ITEM_DRAG) as WorkItemKey
                setOver(null)
                if (!key || !byKey.has(key)) return
                event.preventDefault()
                if (!group.keys.includes(key)) onDropItem(key, group.id)
              }}
              style={{
                ...pct(hub.x, hub.y),
                borderColor: color,
                boxShadow: `0 0 0 5px var(--st-node), 0 0 40px color-mix(in srgb, ${color} 22%, transparent)`,
              }}
              className={cn(
                'absolute flex aspect-square w-[16%] min-w-[96px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border-2 bg-[var(--st-hub)] px-2 text-center outline-offset-6 hover:bg-[var(--st-hover)] focus-visible:outline-3 focus-visible:outline-[var(--st-focus)]',
                phone && 'w-[34%]',
                (selectedGroup === group.id || over === group.id) &&
                  'bg-[var(--st-hover)]',
                over === group.id && 'outline-3 outline-[var(--st-lemon)]',
              )}
            >
              <span className="max-w-full truncate text-sm font-semibold">
                {group.name}
              </span>
              <span className="font-mono text-[11px]" style={{ color }}>
                {group.keys.length} {group.keys.length === 1 ? 'item' : 'items'}
              </span>
            </button>
            {shown.map((key, at) => {
              const item = byKey.get(key)
              if (!item) return null
              const x = hub.x + places[at].dx
              const y = hub.y + places[at].dy
              const west = x < hub.x
              const info = stackNames(key).join(' + ') || 'On the bench'
              const on = selectedItem === key
              return (
                <button
                  key={key}
                  type="button"
                  aria-label={`${item.name}, ${item.kind}, ${info}`}
                  onClick={() => onItem(key)}
                  draggable={!phone}
                  onDragStart={(event) => {
                    event.dataTransfer.setData(ITEM_DRAG, key)
                    event.dataTransfer.effectAllowed = 'move'
                  }}
                  style={{ ...pct(x, y), borderColor: color }}
                  className={cn(
                    'absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-[1.5px] bg-[var(--st-node)] outline-offset-2 hover:bg-[var(--st-hover)] focus-visible:outline-3 focus-visible:outline-[var(--st-focus)]',
                    on && 'outline-2 outline-dashed outline-[var(--st-lemon)]',
                  )}
                >
                  <i className={cn('block size-3', KIND_SHAPE[item.kind])} />
                  <span
                    className={cn(
                      'pointer-events-none absolute text-left text-[13px] leading-tight whitespace-nowrap [text-shadow:0_1px_4px_var(--st-ground)]',
                      phone
                        ? 'top-full mt-0.5 max-w-[96px] -translate-x-0 text-center text-[11px]'
                        : west
                          ? 'right-full mr-1 text-right'
                          : 'left-full ml-1',
                    )}
                  >
                    <span className="block max-w-[130px] truncate">
                      {item.name}
                    </span>
                    {!phone && (
                      <span className="block max-w-[130px] truncate text-[11px] text-[var(--st-muted)]">
                        {info}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
            {group.keys.length > PREVIEWS && (
              <button
                type="button"
                onClick={() => onGroup(group.id)}
                style={pct(hub.x, hub.y + (phone ? 150 : 66))}
                className="absolute min-h-11 -translate-x-1/2 -translate-y-1/2 rounded-full px-3 font-mono text-[11px] whitespace-nowrap underline"
              >
                +{group.keys.length - PREVIEWS} more
              </button>
            )}
          </div>
        ))}
      </div>

      {pages > 1 && (
        <div
          role="group"
          aria-label="Orbit pages"
          className="flex flex-wrap justify-center gap-2 border-t border-[var(--st-line)] p-3"
        >
          {Array.from({ length: pages }, (_, at) => (
            <button
              key={at}
              type="button"
              aria-pressed={page === at}
              onClick={() => setPage(at)}
              className={cn(
                'min-h-11 max-w-40 truncate rounded-full border border-[var(--st-line)] px-4 text-sm',
                page === at
                  ? 'bg-[var(--st-text)] text-[var(--st-tile-ink)]'
                  : 'hover:bg-[var(--st-hover)]',
              )}
            >
              {phone
                ? (groups[at]?.name ?? `Page ${at + 1}`)
                : `Orbit ${at + 1}`}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
