import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { LOCKED_TEXT } from '@/lib/pulled'
import { copyKey, type CopyKind } from '@/lib/savedCopies'
import { NONE_SAVED, recentSaved, type Saved } from '@/lib/savedCopiesCache'

/** Where this item was saved from, and whether it is locked as harmful. */
export function useSavedCopy(kind: CopyKind, id: string) {
  const { user } = useAuth()
  const uid = user?.uid ?? null
  const [saved, setSaved] = useState<Saved>(NONE_SAVED)
  useEffect(() => {
    if (!uid) return
    let live = true
    recentSaved(uid).then(
      (value) => live && setSaved(value),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [uid])
  const key = copyKey(kind, id)
  return { from: saved.copies[key], locked: saved.locked.has(key) }
}

export { LOCKED_TEXT }

export function LockedNotice() {
  return (
    <p role="alert" className="text-sm text-danger-text">
      {LOCKED_TEXT}
    </p>
  )
}

export function SavedOrigin({ kind, id }: { kind: CopyKind; id: string }) {
  const { from, locked } = useSavedCopy(kind, id)
  if (!from && !locked) return null
  return (
    <div className="mt-2 space-y-1.5">
      {from && (
        <span className="inline-flex rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-fg-muted">
          From @{from.author}
        </span>
      )}
      {locked && <LockedNotice />}
    </div>
  )
}
