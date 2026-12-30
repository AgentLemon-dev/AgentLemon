import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { recentSaved } from '@/lib/savedCopiesCache'
import { copiesOf, type CopyKind } from '@/lib/savedCopies'

/**
 * The person's own copy of a public item, remembered across reloads and
 * devices. Signed-out visitors read nothing and load no Firestore code.
 */
export function useMyCopy(kind: CopyKind | undefined, id: string | undefined) {
  const { user } = useAuth()
  const uid = user?.uid
  const owner = uid && kind && id ? `${uid} ${kind}:${id}` : null
  const [found, setFound] = useState<{ owner: string; copy: string } | null>(
    null,
  )
  useEffect(() => {
    if (!uid || !kind || !id || !owner) return
    let live = true
    void (async () => {
      const { copies } = await recentSaved(uid)
      if (copiesOf(copies, kind, id).length === 0) return
      const { ownedCopy } = await import('@/services/copyLocks')
      const copy = await ownedCopy(copies, kind, id)
      if (live && copy) setFound({ owner, copy })
      // A failed read leaves Save showing: pressing it checks again.
    })().catch(() => undefined)
    return () => {
      live = false
    }
  }, [uid, kind, id, owner])
  const remember = useCallback(
    (copy: string) => owner && setFound({ owner, copy }),
    [owner],
  )
  return { copy: found && found.owner === owner ? found.copy : null, remember }
}
