import { BlockPersonButton } from './BlockPersonButton'
import { secondaryButtonClass } from '@/components/ui'

/**
 * Shown in place of an item whose author the visitor blocked, when they open
 * its link directly. Unblocking brings the item back at once.
 */
export function BlockedItemNotice({
  author,
  noun,
  onClose,
}: {
  author: { uid: string; handle: string }
  noun: string
  onClose?: () => void
}) {
  return (
    <div
      role="status"
      className="max-w-xl space-y-3 rounded-2xl border border-line bg-surface p-5 text-sm"
    >
      <p className="font-medium text-fg">
        You blocked @{author.handle}, so this {noun} is hidden.
      </p>
      <p className="text-fg-muted">
        Unblock them to see it again. You can also manage blocks in Settings
        under Blocked people.
      </p>
      <div className="flex flex-wrap gap-2">
        <BlockPersonButton
          uid={author.uid}
          handle={author.handle}
          className={secondaryButtonClass}
        />
        {onClose && (
          <button
            type="button"
            className={secondaryButtonClass}
            onClick={onClose}
          >
            Close
          </button>
        )}
      </div>
    </div>
  )
}
