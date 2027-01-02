import { useId, useState } from 'react'
import { AddressPicker } from '@/components/AddressPicker'
import { usePublishingReview } from '@/components/me/PublishingReview'
import { primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import { slugify } from '@/lib/councilBuilder'
import { parseKey } from '@/lib/profileSaves'
import { addressStatus, freeItemId, ID_MAX } from '@/lib/reservedIds'
import { useCheckAddress, useWithUsed } from '@/lib/useUsedAddresses'
import type { WorkItemKey } from '@/lib/workCategories'
import {
  publishStackItem,
  publishItemName,
  verifyStackPublish,
  type PublishEntry,
  type ReviewedEntry,
} from '@/services/stackPublishing'
import { Dialog } from './parts'

export type ShareAttempt = {
  categoryId: string
  adding?: WorkItemKey
  entries: PublishEntry[]
}

export function ShareStackDialog({
  attempt,
  taken,
  onClose,
  onFinish,
  onPartial,
  onRetry,
}: {
  attempt: ShareAttempt
  taken: readonly string[]
  onClose: () => void
  onFinish: (
    destinations: ReadonlyMap<WorkItemKey, WorkItemKey>,
  ) => Promise<void>
  onPartial: () => Promise<void>
  onRetry: () => void
}) {
  const [step, setStep] = useState<
    'ask' | 'review' | 'committing' | 'stopped' | 'failed'
  >('ask')
  const [approved, setApproved] = useState<ReviewedEntry[]>([])
  const [typed, setTyped] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const entry = attempt.entries[approved.length]
  const kind = entry ? parseKey(entry.key)!.kind : 'skill'
  const field = useId()
  const { publishingReview, reviewBeforeSharing } =
    usePublishingReview<PublishEntry['record']>()

  const blockedIds = new Set(
    [
      ...taken,
      ...approved.map(
        ({ key, reviewed }) => `${parseKey(key)!.kind}:${reviewed.id}`,
      ),
    ]
      .filter((key) => key.startsWith(`${kind}:`) && key !== entry?.key)
      .map((key) => key.slice(kind.length + 1)),
  )
  const base = (entry && slugify(publishItemName(entry.record))) || kind
  const avoid = {
    taken: useWithUsed(kind, blockedIds),
    handle: entry?.record.author.handle,
  }
  const fixed = !!entry && entry.record.visibility !== 'private'
  const address = !entry
    ? ''
    : fixed
      ? entry.record.id
      : (typed ?? freeItemId(kind, base, avoid)).trim()
  const checking = useCheckAddress(
    kind,
    fixed || address === entry?.record.id ? null : address,
  )
  const status = addressStatus(kind, base, fixed ? address : typed, avoid)
  const valid =
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(address) && address.length <= ID_MAX[kind]
  async function finish(entries: ReviewedEntry[]) {
    setStep('committing')
    const submitted = new Map<WorkItemKey, WorkItemKey>()
    let writing = false
    try {
      await verifyStackPublish(entries)
      writing = true
      for (const entry of entries) {
        try {
          await publishStackItem(entry, submitted, (key) =>
            submitted.set(entry.key, key),
          )
        } catch (error) {
          throw new Error(
            `${publishItemName(entry.record)} stopped sharing. ${error instanceof Error ? error.message : ''}`,
            { cause: error },
          )
        }
      }
      await onFinish(submitted)
      onClose()
    } catch (error) {
      let reason =
        error instanceof Error ? error.message : 'Could not share this stack.'
      if (writing) {
        try {
          await onPartial()
        } catch {
          reason += ' The stack’s sharing status could not be updated.'
        }
        const sent = entries
          .filter(({ key }) => submitted.has(key))
          .map(({ record }) => publishItemName(record))
        const waiting = entries
          .filter(({ key }) => !submitted.has(key))
          .map(({ record }) => publishItemName(record))
        reason += ` Submitted for public review: ${sent.join(', ') || 'none'}. Still private or unapproved: ${waiting.join(', ') || 'none'}.`
      }
      setMessage(reason)
      setStep('failed')
    }
  }

  if (step === 'committing')
    return (
      <Dialog title="Sharing your stack" onClose={onClose} busy size="sm">
        <p role="status">Submitting the reviewed items for publishing…</p>
      </Dialog>
    )

  if (step === 'failed' || step === 'stopped')
    return (
      <Dialog
        title="Sharing stopped"
        onClose={onClose}
        size="sm"
        footer={
          <>
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={onClose}
            >
              Close
            </button>
            {step === 'failed' && (
              <button
                type="button"
                className={primaryButtonClass}
                onClick={onRetry}
              >
                Try again
              </button>
            )}
          </>
        }
      >
        <p role="alert">{message}</p>
      </Dialog>
    )

  if (step === 'ask')
    return (
      <Dialog
        title="Not everything in this stack is public"
        onClose={onClose}
        size="sm"
        footer={
          <>
            <button
              type="button"
              data-autofocus
              className={secondaryButtonClass}
              onClick={onClose}
            >
              Keep it private
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              onClick={() => setStep('review')}
            >
              Make all public
            </button>
          </>
        }
      >
        <p>Make them all public and share the stack?</p>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          {attempt.entries.map(({ key, record }) => (
            <li key={key}>{publishItemName(record)}</li>
          ))}
        </ul>
      </Dialog>
    )

  if (!entry) return null
  const prefix = `/${kind}s/`
  const progress = `${approved.length + 1} of ${attempt.entries.length} · ${publishItemName(entry.record)}`
  function stop() {
    setMessage(
      `${publishItemName(entry.record)} stopped sharing. No items were changed.`,
    )
    setStep('stopped')
  }
  function review() {
    reviewBeforeSharing(
      { ...entry.record, id: address, visibility: 'public' },
      (reviewed) => {
        const next = [...approved, { ...entry, reviewed }]
        setTyped(null)
        if (next.length < attempt.entries.length) setApproved(next)
        else void finish(next)
      },
      {
        progress: (
          <p className="text-sm font-semibold text-fg-muted">{progress}</p>
        ),
        onCancel: stop,
        editUrl:
          kind === 'agent'
            ? `/studio?edit=${encodeURIComponent(entry.record.id)}`
            : kind === 'skill'
              ? `/skills/new?edit=${encodeURIComponent(entry.record.id)}`
              : `/councils/${encodeURIComponent(entry.record.id)}?mine=1`,
      },
    )
  }
  return (
    publishingReview ?? (
      <Dialog
        title={progress}
        key={entry.key}
        onClose={stop}
        size="sm"
        footer={
          <>
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={stop}
            >
              Cancel
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              disabled={!valid || checking || status.state === 'taken'}
              onClick={review}
            >
              Review item
            </button>
          </>
        }
      >
        <AddressPicker
          inputId={field}
          mode={fixed ? 'fixed' : 'pick'}
          value={address}
          noun={kind}
          prefix={prefix}
          status={status}
          checking={checking}
          onChange={setTyped}
          moving={address === entry.record.id ? null : entry.record.id}
          problems={
            valid
              ? []
              : [
                  `Use lowercase letters, digits and single hyphens, up to ${ID_MAX[kind]} characters.`,
                ]
          }
        />
      </Dialog>
    )
  )
}
