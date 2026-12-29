import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { lockedCopies } from '@/lib/pulled'
import { copyKey, type CopyKind, type SavedCopy } from '@/lib/savedCopies'

interface Saved {
  copies: Record<string, SavedCopy>
  locked: ReadonlySet<string>
}

const NONE: Saved = { copies: {}, locked: new Set() }
/** One read per person for a screenful of cards. */
let cache: { uid: string; at: number; value: Promise<Saved> } | null = null
const FRESH_MS = 15_000

async function load(): Promise<Saved> {
  const { savedCopiesStore } = await import('@/services/savedCopiesStore')
  const store = await savedCopiesStore()
  const doc = await store.load()
  if (Object.keys(doc.copies).length === 0) return NONE
  return { copies: doc.copies, locked: lockedCopies(doc, await store.pulled()) }
}

/** Where this item was saved from, and whether it is locked as harmful. */
export function useSavedCopy(kind: CopyKind, id: string) {
  const { user } = useAuth()
  const uid = user?.uid ?? null
  const [saved, setSaved] = useState<Saved>(NONE)
  useEffect(() => {
    if (!uid) return
    let live = true
    if (!cache || cache.uid !== uid || Date.now() - cache.at > FRESH_MS)
      cache = { uid, at: Date.now(), value: load() }
    cache.value.then(
      (value) => live && setSaved(value),
      () => {
        cache = null
      },
    )
    return () => {
      live = false
    }
  }, [uid])
  const key = copyKey(kind, id)
  return { from: saved.copies[key], locked: saved.locked.has(key) }
}

export const LOCKED_TEXT =
  'Removed as harmful. This copy is locked: it can’t be installed or shared. You can delete it.'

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
