import type { PinsState } from '@/components/stacks/PinnedItems'
import { StackTile } from '@/components/stacks/parts'
import type { usePublicStacks } from '@/components/stacks/usePublicStacks'
import { placementOf } from '@/lib/stacks'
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
 * Which AIs load an item: one checkbox per AI. Checking adds the AI (the item
 * can sit on several); unchecking from every AI puts it on the bench. This is
 * what the connector's get_my_stack reads, so Claude still sees its own list.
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
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium text-fg">
        AIs that load this
      </legend>
      <p className="text-sm text-fg-muted">
        {covered.length === 0
          ? 'No AI loads it yet (on the bench).'
          : 'Each checked AI can load it when you ask.'}
      </p>
      <ul className="mt-2 space-y-1">
        {doc.stacks.map((stack) => {
          const on = covered.includes(stack.id)
          return (
            <li key={stack.id}>
              <label className="flex min-h-11 items-center gap-3 rounded-xl px-2 text-fg hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => actions.setCovered(itemKey, stack.id, !on)}
                  aria-label={`${stack.name} loads ${name}`}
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
  )
}
