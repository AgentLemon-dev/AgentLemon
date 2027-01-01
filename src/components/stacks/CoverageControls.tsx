import { StackTile } from './parts'
import { placementOf } from '@/lib/stacks'
import type { ItemKey, StacksDoc } from '@/types/stack'

export interface CoverageActions {
  setCovered: (key: ItemKey, aiId: string, on: boolean) => void
  openSplit: (councilId: string) => void
  addAi: () => void
  rules: () => void
}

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
        AIs that run this item
      </legend>
      {!doc.stacks.length && (
        <p className="text-sm text-fg-muted">Add an AI from Your AIs first.</p>
      )}
      {doc.stacks.map((ai) => (
        <label
          key={ai.id}
          className="flex min-h-11 items-center gap-3 rounded-xl px-2 text-fg hover:bg-surface-2"
        >
          <input
            type="checkbox"
            checked={covered.includes(ai.id)}
            onChange={(event) =>
              actions.setCovered(itemKey, ai.id, event.target.checked)
            }
            aria-label={`Use ${name} in ${ai.name}`}
            className="size-5"
          />
          <StackTile stack={ai} size="sm" />
          {ai.name}
        </label>
      ))}
    </fieldset>
  )
}
