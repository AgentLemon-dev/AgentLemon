import { ChevronDown, Plus, Route, Scissors } from 'lucide-react'
import { PinnedItems, type PinsState } from '@/components/stacks/PinnedItems'
import { StackShareSwitch } from '@/components/stacks/StackShareSwitch'
import { StackTile, type MoveTarget } from '@/components/stacks/parts'
import type { LoadedItem } from '@/components/stacks/useStacks'
import type { usePublicStacks } from '@/components/stacks/usePublicStacks'
import { cn, primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import { BENCH_LABEL, MAX_STACKS, placementOf } from '@/lib/stacks'
import { Link } from '@/router/Router'
import type { ItemKey, StacksDoc } from '@/types/stack'

/** What the By category page can do to AI coverage. Wired in StacksPage. */
export interface CoverageActions {
  openMove: (target: MoveTarget) => void
  openSplit: (councilId: string) => void
  newStack: () => void
  rules: () => void
  sharing: ReturnType<typeof usePublicStacks>
  pins: PinsState
}

const chip =
  'inline-flex min-h-11 items-center gap-1 rounded-full border border-border bg-surface px-3 text-sm text-fg hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg'

/**
 * Which AIs load an item. One button per AI that covers it (choosing opens
 * the same Move menu the old board used, with "Also keep in"), or one for the
 * bench. Councils can be split across AIs. This writes AI coverage only; it
 * never touches the item's category.
 */
export function Coverage({
  doc,
  item,
  actions,
}: {
  doc: StacksDoc
  item: Pick<LoadedItem, 'kind' | 'id' | 'name'>
  actions: CoverageActions
}) {
  const key = `${item.kind}:${item.id}` as ItemKey
  const stacks = (placementOf(doc, key)?.stacks ?? [])
    .map((id) => doc.stacks.find((stack) => stack.id === id))
    .filter((stack): stack is NonNullable<typeof stack> => !!stack)
  const open = (
    event: React.MouseEvent<HTMLButtonElement>,
    from: string | null,
  ) => {
    const box = event.currentTarget.getBoundingClientRect()
    actions.openMove({
      key,
      from,
      name: item.name,
      anchor: { x: box.left, y: box.bottom + 4 },
    })
  }
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <span className="text-sm text-fg-muted">Loads in</span>
      {stacks.length === 0 ? (
        <button
          type="button"
          className={chip}
          onClick={(event) => open(event, null)}
          aria-label={`${item.name}: on the bench, choose an AI`}
        >
          {BENCH_LABEL}
          <ChevronDown className="size-4" aria-hidden="true" />
        </button>
      ) : (
        stacks.map((stack) => (
          <button
            key={stack.id}
            type="button"
            className={chip}
            onClick={(event) => open(event, stack.id)}
            aria-label={`${item.name}: loads in ${stack.name}, change`}
          >
            {stack.name}
            <ChevronDown className="size-4" aria-hidden="true" />
          </button>
        ))
      )}
      {item.kind === 'council' && (
        <button
          type="button"
          className={chip}
          onClick={() => actions.openSplit(item.id)}
        >
          <Scissors className="size-4" aria-hidden="true" />
          Split across AIs
        </button>
      )}
    </div>
  )
}

/** Your AIs: one card per stack, plus rules, new stack and pinned items. */
export function YourAis({
  doc,
  items,
  actions,
}: {
  doc: StacksDoc
  items: readonly LoadedItem[]
  actions: CoverageActions
}) {
  const count = (id: string) =>
    items.filter((item) =>
      placementOf(doc, `${item.kind}:${item.id}`)?.stacks.includes(id),
    ).length
  return (
    <section aria-labelledby="your-ais" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="your-ais"
            className="text-2xl font-semibold tracking-[-0.01em] text-fg"
          >
            Your AIs
          </h2>
          <p className="text-sm text-fg-muted">
            Which AI loads each item. Moving an item here never changes its
            category.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={actions.rules}
            className={secondaryButtonClass}
          >
            <Route className="size-4" aria-hidden="true" />
            Routing rules
          </button>
          <button
            type="button"
            onClick={actions.newStack}
            disabled={doc.stacks.length >= MAX_STACKS}
            className={primaryButtonClass}
          >
            <Plus className="size-4" aria-hidden="true" />
            New stack
          </button>
        </div>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {doc.stacks.map((stack) => (
          <li
            key={stack.id}
            className={cn('rounded-2xl border border-border bg-surface p-4')}
          >
            <div className="flex items-center gap-3">
              <StackTile stack={stack} />
              <div className="min-w-0">
                <p className="font-medium break-words text-fg">{stack.name}</p>
                <p className="text-sm text-fg-muted">
                  {count(stack.id)} {count(stack.id) === 1 ? 'item' : 'items'}
                </p>
              </div>
              <Link
                to={`/stacks/${stack.id}`}
                className="ml-auto text-sm font-semibold text-fg underline underline-offset-4"
              >
                Settings
              </Link>
            </div>
            <StackShareSwitch
              stack={stack}
              items={items}
              sharing={actions.sharing}
              compact
            />
          </li>
        ))}
      </ul>
      <PinnedItems stacks={doc.stacks} pins={actions.pins} />
    </section>
  )
}
