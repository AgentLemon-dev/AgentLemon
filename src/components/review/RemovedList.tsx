import { Loader2 } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  Notice,
  primaryButton,
  secondaryButton,
  smallButton,
  StatusText,
} from '@/components/studio/parts'
import { clearAsked } from '@/lib/askedCounts'
import type { RemovedState } from '@/lib/removedItems'
import type { CopyKind } from '@/lib/savedCopies'
import type { RemovedItem, RemovedRef } from '@/services/removedItems'

const PAGE = 10
const service = () => import('@/services/removedItems')

const EXPLAIN: Record<RemovedState, string> = {
  restore:
    'Unchanged since it was removed. Restore puts it back up and unlocks every saved copy.',
  unlock:
    'The removed text is unchanged, and the item is either live already or not public. Restore unlocks every saved copy and changes nothing else.',
  own: 'You wrote this, so another reviewer has to restore it.',
  changed:
    'The author changed it after it was removed, so it goes through review as usual. Old copies stay locked.',
  hidden:
    'The author has hidden it from reviewers. It can be checked again once it is public.',
  deleted: 'The author deleted it, so there is nothing to put back.',
  unknown:
    'There is no saved copy of the removed text to compare with, so it cannot be restored here.',
}

/** The fourth tab of a review queue: items taken down as harmful. */
export function RemovedList({
  kind,
  render,
}: {
  kind: CopyKind
  /** Shows the removed text in full. */
  render: (record: Record<string, unknown>) => ReactNode
}) {
  const [refs, setRefs] = useState<RemovedRef[] | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    setRefs(null)
    try {
      setRefs(await (await service()).listRemoved(kind))
    } catch {
      setError('Could not load the removed items.')
    }
  }, [kind])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="space-y-3">
      {error && (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      )}
      {!refs && !error && (
        <p className="inline-flex items-center gap-2" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading…
        </p>
      )}
      {refs?.length === 0 && (
        <p className="rounded-3xl bg-surface p-6 text-center text-fg-muted">
          No {kind} is removed as harmful.
        </p>
      )}
      <ul className="space-y-3">
        {refs?.slice(0, shown).map((ref) => (
          <Removed key={ref.id} kind={kind} {...ref} render={render} />
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {refs && refs.length > shown && (
          <button
            type="button"
            className={smallButton}
            onClick={() => setShown(shown + PAGE)}
          >
            Show more
          </button>
        )}
        {(refs || error) && (
          <button type="button" className={smallButton} onClick={load}>
            Refresh the list
          </button>
        )}
      </div>
    </div>
  )
}

function Removed({
  kind,
  id,
  asked,
  render,
}: RemovedRef & {
  kind: CopyKind
  render: (record: Record<string, unknown>) => ReactNode
}) {
  const [item, setItem] = useState<RemovedItem | null>(null)
  const [open, setOpen] = useState(false)
  const [waiting, setWaiting] = useState(asked)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    service()
      .then((s) => s.loadRemoved(kind, id))
      .then((next) => active && setItem(next))
      .catch(() => active && setError('Could not load this item.'))
    return () => {
      active = false
    }
  }, [kind, id])

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true)
    setError('')
    try {
      await action()
      clearAsked(kind, id)
      setWaiting(false)
      setDone(success)
    } catch {
      setError('That did not work. Refresh the list and try again.')
    } finally {
      setBusy(false)
    }
  }

  const state = item?.state
  const name = String(item?.removed?.name ?? id)
  const restorable = state === 'restore' || state === 'unlock'
  return (
    <li className="space-y-3 rounded-3xl bg-surface p-5">
      <div>
        <h3 className="break-words font-semibold text-fg">{name}</h3>
        <p className="break-all text-xs text-fg-muted">
          {id}
          {item?.removed ? ` · v${String(item.removed.version)}` : ''}
        </p>
        {waiting && (
          <StatusText tone="amber">The author asked for a review</StatusText>
        )}
      </div>
      {state && <p className="text-fg-muted">{EXPLAIN[state]}</p>}
      {item?.removed && (
        <>
          <button
            type="button"
            className={smallButton}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Hide the removed text' : 'Read the removed text'}
            <span className="sr-only"> of {name}</span>
          </button>
          {open && <div className="min-w-0">{render(item.removed)}</div>}
        </>
      )}
      {error && (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      )}
      {done ? (
        <Notice tone="success" role="status">
          {done}
        </Notice>
      ) : (
        item && (
          <div className="flex flex-wrap gap-2">
            {restorable && (
              <button
                type="button"
                className={primaryButton}
                disabled={busy}
                onClick={() =>
                  window.confirm(
                    `Restore ${name}? Every saved copy of it unlocks.`,
                  ) &&
                  run(
                    async () =>
                      (await service()).restoreRemoved(kind, id, state),
                    state === 'restore'
                      ? 'Restored. Saved copies are unlocked, and it returns to the site within about an hour.'
                      : 'Saved copies are unlocked.',
                  )
                }
              >
                Restore
              </button>
            )}
            {waiting && (
              <button
                type="button"
                className={secondaryButton}
                disabled={busy}
                onClick={() =>
                  run(
                    async () => (await service()).keepRemoved(kind, id),
                    'Kept removed. The request is closed.',
                  )
                }
              >
                Keep removed
              </button>
            )}
          </div>
        )
      )}
    </li>
  )
}
