import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Notice } from '@/components/studio/parts'
import {
  removeSaved,
  type ProfileSaves,
  type SavedVisibility,
} from '@/lib/profileSaves'
import { forgetMySaves } from './BookmarkButton'
import { SavedItems } from './SavedItems'
import { SavedSettings } from './SavedSettings'

/** Your own Saved tab: remove bookmarks and choose who can see the tab. */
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
      .catch(() => live && setError('Could not load your Bookmarks tab.'))
    return () => {
      live = false
    }
  }, [uid])
  useEffect(
    () => onCount?.(saves ? saves.items.length : null),
    [saves, onCount],
  )

  async function update(next: ProfileSaves) {
    if (!uid) return
    const before = saves
    setSaves(next)
    setBusy(true)
    setError('')
    try {
      const api = await import('@/services/profileSaves')
      setSaves(await api.saveProfileSaves(next))
      forgetMySaves(uid)
    } catch {
      setSaves(before)
      setError('Could not save the change. Try again.')
    } finally {
      setBusy(false)
    }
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
            update({ ...saves, visibility })
          }
        />
      )}
      {saves ? (
        <SavedItems
          keys={saves.items}
          onRemove={(key) => update(removeSaved(saves, key))}
          emptyText="Nothing saved yet. Press Bookmark on any public agent, skill or council to add it here."
        />
      ) : (
        !error && <p role="status">Loading your Bookmarks tab…</p>
      )}
    </div>
  )
}
