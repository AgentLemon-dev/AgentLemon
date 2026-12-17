import type { PinsState } from '@/components/stacks/PinnedItems'
import { StackTile } from '@/components/stacks/parts'
import type { usePublicStacks } from '@/components/stacks/usePublicStacks'
import { BENCH_LABEL, placementOf } from '@/lib/stacks'
import type { ItemKey, StacksDoc } from '@/types/stack'

/** What the Stacks page can do to AI coverage. Wired in StacksPage. */
export interface CoverageActions {
  /** Make an AI load an item (or stop). Never touches the item's category. */
  setCovered: (key: ItemKey, stackId: string, on: boolean) => void
  openSplit: (councilId: string) => void
  newStack: () => void
  rules: () => void
  sharing: ReturnType<typeof usePublicStacks>
  pins: PinsState
}

/**
 * "Move to" and "Also use in" for one item. Move to picks the AI that mainly
 * uses it (or "Not in an AI yet"). Also use in adds it to other AIs without
 * moving it. Each change saves at once. This is what the connector's
 * get_my_stack reads, so Claude still sees its own list.
 */
export function CoverageChecks({
  doc,
  itemKey,
  name,
  actions,
}: {
  doc: StacksDoc
  itemKey: ItemKey
  name: string
  actions: CoverageActions
}) {
  const covered = placementOf(doc, itemKey)?.stacks ?? []
  const main = covered[0] ?? null
  const others = doc.stacks.filter((stack) => stack.id !== main)

  function moveTo(target: string | null) {
    if (target === main) return
    if (target !== null) actions.setCovered(itemKey, target, true)
    if (main !== null) actions.setCovered(itemKey, main, false)
  }

  const radio =
    'flex min-h-11 items-center gap-3 rounded-xl px-2 text-fg hover:bg-surface-2'
  return (
    <div className="space-y-5">
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium text-fg">Move to</legend>
        <ul className="mt-1 space-y-1">
          {doc.stacks.map((stack) => (
            <li key={stack.id}>
              <label className={radio}>
                <input
                  type="radio"
                  name={`move-${itemKey}`}
                  checked={main === stack.id}
                  onChange={() => moveTo(stack.id)}
                  aria-label={`Move ${name} to ${stack.name}`}
                  className="size-5"
                />
                <StackTile stack={stack} size="sm" />
                <span>{stack.name}</span>
              </label>
            </li>
          ))}
          <li>
            <label className={radio}>
              <input
                type="radio"
                name={`move-${itemKey}`}
                checked={main === null}
                onChange={() => {
                  for (const id of covered)
                    actions.setCovered(itemKey, id, false)
                }}
                aria-label={`Take ${name} out of every AI`}
                className="size-5"
              />
              <span>{BENCH_LABEL}</span>
            </label>
          </li>
        </ul>
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium text-fg">Also use in</legend>
        <p className="text-sm text-fg-muted">
          {main === null
            ? 'Move it to an AI first.'
            : 'Keeps it where it is and adds it to another AI.'}
        </p>
        <ul className="mt-1 space-y-1">
          {others.map((stack) => {
            const on = covered.includes(stack.id)
            return (
              <li key={stack.id}>
                <label className={radio}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={main === null}
                    onChange={() => actions.setCovered(itemKey, stack.id, !on)}
                    aria-label={`Also use ${name} in ${stack.name}`}
                    className="size-5"
                  />
                  <StackTile stack={stack} size="sm" />
                  <span>{stack.name}</span>
                </label>
              </li>
            )
          })}
        </ul>
      </fieldset>
    </div>
  )
}
