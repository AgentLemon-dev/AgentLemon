import type { RefObject } from 'react'
import { cn, primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import type { WorkItemKey, WorkItemPlacement } from '@/lib/workCategories'
import { Dialog } from './parts'
import type { LoadedItem } from './useStacks'
import type { WaitingDisplayItem } from './useWaitingItems'

export function hiddenItemCount(count: number) {
  return `${count} ${count === 1 ? 'item' : 'items'}`
}

export function HideItemsDialog({
  items,
  byKey,
  waitingByKey,
  sharedNames,
  waitingForShares,
  busy,
  problem,
  onClose,
  onHide,
}: {
  items: readonly WorkItemPlacement[]
  byKey: ReadonlyMap<WorkItemKey, LoadedItem>
  waitingByKey?: ReadonlyMap<WorkItemKey, WaitingDisplayItem>
  sharedNames: readonly string[]
  waitingForShares: boolean
  busy: boolean
  problem: string
  onClose: () => void
  onHide: () => void
}) {
  const single =
    items.length === 1
      ? (byKey.get(items[0][0]) ?? waitingByKey?.get(items[0][0]))
      : null
  return (
    <Dialog
      title={`Hide ${hiddenItemCount(items.length)} from Stacks?`}
      caption={single?.name}
      onClose={onClose}
      busy={busy}
      size="sm"
      footer={
        <>
          <button
            type="button"
            data-autofocus
            disabled={busy}
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || waitingForShares}
            onClick={onHide}
            className={primaryButtonClass}
          >
            {busy
              ? 'Hiding…'
              : single
                ? 'Hide item'
                : `Hide ${hiddenItemCount(items.length)}`}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-fg">
        <p>
          Your AIs can still use them. You can show hidden items again from
          Stacks.
        </p>
        {waitingForShares && <p>Checking whether this stack is shared…</p>}
        {sharedNames.length > 0 && (
          <p>
            Hiding will remove {single ? 'this item' : 'these items'} from the
            shared stack {sharedNames.join(', ')}.{' '}
            {single ? 'The item keeps its' : 'Items keep their'} current
            visibility.
          </p>
        )}
        {problem && (
          <p role="alert" className="text-danger-text">
            {problem}
          </p>
        )}
      </div>
    </Dialog>
  )
}

export function HiddenItemsDialog({
  keys,
  byKey,
  waitingByKey,
  busy,
  problem,
  onClose,
  onShow,
  showAllButton,
}: {
  keys: readonly WorkItemKey[]
  byKey: ReadonlyMap<WorkItemKey, LoadedItem>
  waitingByKey?: ReadonlyMap<WorkItemKey, WaitingDisplayItem>
  busy: boolean
  problem: string
  onClose: () => void
  onShow: (keys: readonly WorkItemKey[]) => void
  showAllButton: RefObject<HTMLButtonElement | null>
}) {
  return (
    <Dialog
      title={`Hidden (${keys.length})`}
      caption="Shown items go to No stack."
      size="sm"
      busy={busy}
      onClose={onClose}
      footer={
        <button
          type="button"
          ref={showAllButton}
          data-autofocus
          disabled={busy}
          onClick={() => onShow(keys)}
          className={primaryButtonClass}
        >
          Show all
        </button>
      }
    >
      <ul className="divide-y divide-line">
        {keys.map((key) => {
          const item = byKey.get(key) ?? waitingByKey?.get(key)
          if (!item) return null
          return (
            <li
              key={key}
              className="flex items-center justify-between gap-3 py-2"
            >
              <div className="min-w-0">
                <p className="break-words font-medium text-fg">{item.name}</p>
                <p className="text-xs capitalize text-fg-muted">
                  {item.kind}
                  {waitingByKey?.has(key) && ' · Pending verification'}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                className={cn(secondaryButtonClass, 'shrink-0 px-3')}
                aria-label={`Show ${item.name} again`}
                onClick={() => onShow([key])}
              >
                Show again
              </button>
            </li>
          )
        })}
      </ul>
      {problem && (
        <p role="alert" className="mt-3 text-sm text-danger-text">
          {problem}
        </p>
      )}
    </Dialog>
  )
}
