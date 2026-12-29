import { useEffect, useRef } from 'react'
import type { AgentManifest } from '@/types/agent'
import { BlockedItemNotice } from './BlockedItemNotice'

/** Opened over the catalog when a link points at an agent by a blocked author. */
export function BlockedAgentDialog({
  agent,
  onClose,
}: {
  agent: AgentManifest
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label="Blocked author"
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-xl rounded-2xl border border-line bg-surface p-0 text-fg backdrop:bg-page/75"
    >
      <BlockedItemNotice author={agent.author} noun="agent" onClose={onClose} />
    </dialog>
  )
}
