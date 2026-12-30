import { useEffect, useRef } from 'react'

/** Opened over the catalog when a link points at an agent removed as harmful. */
export function RemovedAgentDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label="Agent removed"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-xl rounded-2xl border border-line bg-surface p-5 text-fg backdrop:bg-page/75"
    >
      <h2 className="mb-2 text-xl font-semibold">Agent removed</h2>
      <p className="mb-4">This was removed as harmful.</p>
      <button
        type="button"
        onClick={onClose}
        className="inline-flex h-11 items-center rounded-full bg-surface-2 px-5 font-semibold"
      >
        Close
      </button>
    </dialog>
  )
}
