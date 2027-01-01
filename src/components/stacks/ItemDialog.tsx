import { Scissors } from 'lucide-react'
import {
  CoverageChecks,
  type CoverageActions,
} from '@/components/stacks/CoverageControls'
import { Dialog } from '@/components/stacks/parts'
import type { LoadedItem } from '@/components/stacks/useStacks'
import { secondaryButtonClass } from '@/components/ui'
import { UNSORTED, type WorkCategory } from '@/lib/workCategories'
import type { ItemKey, StacksDoc } from '@/types/stack'

/**
 * The pop-up for one item. Category and AI coverage are two separate
 * settings: this edits both, and each change saves at once.
 */
export function ItemDialog({
  item,
  doc,
  categories,
  categoryId,
  onCategory,
  actions,
  onHide,
  onClose,
}: {
  item: LoadedItem
  doc: StacksDoc
  categories: readonly WorkCategory[]
  categoryId: string
  onCategory: (id: string) => void
  actions: CoverageActions
  onHide: () => void
  onClose: () => void
}) {
  const key = `${item.kind}:${item.id}` as ItemKey
  return (
    <Dialog
      title={item.name}
      caption={<span className="capitalize">{item.kind}</span>}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <button
            type="button"
            onClick={onHide}
            className={secondaryButtonClass}
          >
            Hide from Stacks
          </button>
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Done
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <CoverageChecks
          doc={doc}
          itemKey={key}
          name={item.name}
          actions={actions}
        />
        <label className="block">
          <span className="text-sm font-medium text-fg">Stack</span>
          <select
            value={categoryId}
            onChange={(event) => onCategory(event.target.value)}
            data-autofocus
            className="mt-1 block min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-fg"
          >
            <option value={UNSORTED}>No stack</option>
            {categories.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        {item.kind === 'council' && (
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={() => {
              onClose()
              actions.openSplit(item.id)
            }}
          >
            <Scissors className="size-4" aria-hidden="true" />
            Split across AIs
          </button>
        )}
      </div>
    </Dialog>
  )
}
