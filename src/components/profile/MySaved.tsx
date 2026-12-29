import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Notice } from '@/components/studio/parts'
import {
  parseKey,
  type SavedKey,
  type ProfileSaves,
  type SavedVisibility,
} from '@/lib/profileSaves'
import { SavedItems } from './SavedItems'
import { useVisibleLiked } from './likedRows'
import { SavedSettings } from './SavedSettings'

const NOTHING: readonly SavedKey[] = []

/** Your own Liked list: take a like back and choose who can see the list. */
export function MySaved({
  onCount,
}: {
  onCount?: (count: number | null) => void
}) {
  const { user } = useAuth()
  const uid = user?.uid ?? null
  const [saves, setSaves] = useState<ProfileSaves | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!uid) return
    let live = true
    import('@/services/profileSaves')
      .then((api) => api.getProfileSaves(uid))
      .then((value) => live && setSaves(value))
      .catch(() => live && setError('Could not load your Liked list.'))
    return () => {
      live = false
    }
  }, [uid])
  // Counts what the list shows: taken-down and blocked items are left out.
  const shown = useVisibleLiked(saves?.items ?? NOTHING)
  useEffect(
    () => onCount?.(saves && shown.rows ? shown.rows.length : null),
    [saves, shown.rows, onCount],
  )

  async function update(
    change: (
      api: typeof import('@/services/profileSaves'),
    ) => Promise<ProfileSaves>,
    /** Shown while the write runs. */
    hoped?: ProfileSaves,
  ) {
    const before = saves
    if (hoped) setSaves(hoped)
    setBusy(true)
    setError('')
    try {
      setSaves(await change(await import('@/services/profileSaves')))
    } catch {
      setSaves(before)
      setError('Could not save the change. Try again.')
    } finally {
      setBusy(false)
    }
  }

  /** Removing from the list takes the thumbs up back too. */
  async function unlike(key: SavedKey) {
    if (!uid) return
    const parsed = parseKey(key)
    if (parsed && parsed.kind !== 'council') {
      try {
        const [{ getFirebaseServices }, ratings] = await Promise.all([
          import('@/lib/firebase'),
          import('@/services/ratings'),
        ])
        const { db } = getFirebaseServices()
        const { kind, id } = parsed
        if ((await ratings.readUserVote(db, kind, id, uid)) === 'up')
          await ratings.castVote(db, kind, id, uid, 'up')
      } catch (caught) {
        // An item that is gone has no vote to take back. Anything else keeps
        // the item listed, or the vote would put it straight back.
        const { code, message } = caught as { code?: string; message?: string }
        if (
          code !== 'permission-denied' &&
          !/does not exist/.test(message ?? '')
        ) {
          setError('Could not remove it. Try again.')
          return
        }
      }
    }
    await update((api) => api.setLiked(key, false))
  }

  return (
    <div className="space-y-4">
      {error && (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      )}
      {saves && (
        <SavedSettings
          value={saves.visibility}
          busy={busy}
          onChange={(visibility: SavedVisibility) =>
            void update((api) => api.setLikedVisibility(visibility), {
              ...saves,
              visibility,
            })
          }
        />
      )}
      {saves ? (
        <SavedItems
          keys={saves.items}
          onRemove={(key) => void unlike(key)}
          emptyText="Nothing here. Give an agent or skill a thumbs up and it shows here."
        />
      ) : (
        !error && <p role="status">Loading your Liked list…</p>
      )}
    </div>
  )
}
