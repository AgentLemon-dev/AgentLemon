import { Plus, Route } from 'lucide-react'
import { PinnedItems, type PinsState } from '@/components/stacks/PinnedItems'
import { StackShareSwitch } from '@/components/stacks/StackShareSwitch'
import { Dialog, StackTile } from '@/components/stacks/parts'
import type { LoadedItem } from '@/components/stacks/useStacks'
import type { usePublicStacks } from '@/components/stacks/usePublicStacks'
import { primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import { MAX_STACKS, placementOf } from '@/lib/stacks'
import { Link } from '@/router/Router'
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

/** Your AIs: one card per stack, plus rules, new stack and pinned items. */
export function YourAisDialog({
  doc,
  items,
  actions,
  onClose,
}: {
  doc: StacksDoc
  items: readonly LoadedItem[]
  actions: CoverageActions
  onClose: () => void
}) {
  const count = (id: string) =>
    items.filter((item) =>
      placementOf(doc, `${item.kind}:${item.id}`)?.stacks.includes(id),
    ).length
  return (
    <Dialog
      title="Your AIs"
      caption="Which AI loads each item. Changing this never changes an item's category."
      onClose={onClose}
      size="lg"
      footer={
        <>
          <button
            type="button"
            onClick={() => {
              onClose()
              actions.rules()
            }}
            className={secondaryButtonClass}
          >
            <Route className="size-4" aria-hidden="true" />
            Routing rules
          </button>
          <button
            type="button"
            onClick={() => {
              onClose()
              actions.newStack()
            }}
            disabled={doc.stacks.length >= MAX_STACKS}
            className={primaryButtonClass}
          >
            <Plus className="size-4" aria-hidden="true" />
            New stack
          </button>
        </>
      }
    >
      <ul className="grid gap-3 sm:grid-cols-2">
        {doc.stacks.map((stack) => (
          <li
            key={stack.id}
            className="rounded-2xl border border-border bg-surface p-4"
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
      <div className="mt-4">
        <PinnedItems stacks={doc.stacks} pins={actions.pins} />
      </div>
    </Dialog>
  )
}
