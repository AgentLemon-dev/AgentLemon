import { useEffect, useId, useRef, useState } from 'react'
import { BadgeCheck, Clock, ShieldAlert } from 'lucide-react'
import { cn } from '@/components/ui'
import {
  useVerification,
  VERIFICATION_DISCLAIMER,
  VERIFICATION_EXPLAINER,
  VERIFICATION_LABEL,
  type ItemKind,
  type Verification,
} from '@/lib/verification'

const ICON = { verified: BadgeCheck, unverified: ShieldAlert, pending: Clock }
const TONE: Record<Verification, string> = {
  verified: 'text-success-text',
  unverified: 'text-fg-muted',
  pending: 'text-fg-muted',
}

/**
 * A small status pill. Clicking it explains what the status means. It sits
 * above a card's stretched link, so it stays clickable.
 */
export function VerificationBadge({
  kind,
  id,
  state: known,
  className,
}: {
  kind: ItemKind
  id: string
  /** Pass a state when the caller already knows it (an author's own item). */
  state?: Verification | null
  className?: string
}) {
  const loaded = useVerification(kind, id)
  const state = known ?? loaded
  const [open, setOpen] = useState(false)
  if (!state) return null
  const Icon = ICON[state]
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cn(
          // The ::after grows the tap area to 44 px without changing the look.
          "relative z-10 inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium after:absolute after:-inset-x-1 after:-inset-y-2.5 after:content-[''] hover:text-fg",
          TONE[state],
          className,
        )}
      >
        <Icon className="size-3.5" aria-hidden="true" />
        {VERIFICATION_LABEL[state]}
      </button>
      {open && <Explainer state={state} onClose={() => setOpen(false)} />}
    </>
  )
}

function Explainer({
  state,
  onClose,
}: {
  state: Verification
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      onCancel={onClose}
      onClick={(event) => event.target === dialog.current && onClose()}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-line bg-surface p-5 text-fg backdrop:bg-page/80 sm:p-7"
    >
      <div className="space-y-3 text-sm">
        <h2 id={title} className="text-xl font-semibold">
          {VERIFICATION_LABEL[state]}
        </h2>
        <p>{VERIFICATION_EXPLAINER[state]}</p>
        <p className="text-fg-muted">{VERIFICATION_DISCLAIMER}</p>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-10 items-center rounded-full bg-surface-2 px-5 text-sm font-semibold"
        >
          Close
        </button>
      </div>
    </dialog>
  )
}
