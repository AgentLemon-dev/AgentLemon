import { HoverExplainer, explainers } from '@/components/detail/SaveExplainer'
import { Bookmark, BookmarkCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { BookmarkAis } from '@/components/profile/BookmarkAis'
import { cn } from '@/components/ui'
import {
  addSaved,
  removeSaved,
  savedKey,
  type ProfileSaves,
  type SavedKind,
} from '@/lib/profileSaves'

/**
 * The bell alerts when a bookmark's public version is newer than the one this
 * account saw. Record the version at the moment of bookmarking, so an update
 * published before the bell's next check still rings.
 */
async function rememberVersion(kind: 'agent' | 'skill', id: string) {
  try {
    const [{ skillRepository }, { agentRepository }, bell, alerts] =
      await Promise.all([
        import('@/lib/skillRepository'),
        import('@/lib/agentRepository'),
        import('@/services/bellSeen'),
        import('@/lib/bellAlerts'),
      ])
    const version =
      kind === 'skill'
        ? await skillRepository
            .listSkills()
            .then((r) =>
              r.state === 'error'
                ? undefined
                : r.skills.find((s) => s.id === id)?.version,
            )
        : (await agentRepository.getAgent(id))?.version
    if (!version) return
    const store = await bell.bellSeenStore()
    const doc = await store.load()
    const key = `${kind}:${id}`
    if (
      doc.saved[key] ||
      Object.keys(doc.saved).length >= alerts.MAX_SAVED_SEEN
    )
      return
    await store.save({
      ...doc,
      saved: { ...doc.saved, [key]: version },
      updated_at: new Date().toISOString(),
    })
  } catch {
    /* the bell records it on its next check instead */
  }
}

// One read per signed-in person per visit, shared by every button on screen.
const mine = new Map<string, Promise<ProfileSaves>>()
async function load(uid: string): Promise<ProfileSaves> {
  const api = await import('@/services/profileSaves')
  return (await api.getProfileSaves(uid)) as ProfileSaves
}
/** Removing a bookmark also stops your AIs using it. */
async function dropAis(kind: 'agent' | 'skill', id: string) {
  try {
    const [{ stackPinStore }, { pinKey, removePin }] = await Promise.all([
      import('@/services/stackStore'),
      import('@/lib/stackPins'),
    ])
    const key = pinKey(kind, id)
    await (
      await stackPinStore()
    ).change((current) =>
      (current.pins[key]?.stacks ?? []).reduce(
        (next, from) => removePin(next, key, from, new Date()),
        current,
      ),
    )
  } catch {
    // Nothing to remove, or signed out: the bookmark itself is already gone.
  }
}

export function forgetMySaves(uid: string) {
  mine.delete(uid)
}

/**
 * Bookmarks a public item to the Bookmarks tab of your profile (shown as an
 * icon, README section 4, 2026-12-16). This is not "Make my version",
 * which makes a private copy: a bookmark is only a pointer, so it follows the
 * author's updates and nothing private can leak through the tab. With
 * `explain`, hovering shows what it does (README section 4, 2026-12-17).
 */
export function BookmarkButton({
  kind,
  id,
  compact = false,
  explain = false,
}: {
  kind: SavedKind
  id: string
  compact?: boolean
  /** Show the hover card that explains Bookmark vs Make my version. */
  explain?: boolean
}) {
  const { user, openSignIn } = useAuth()
  const uid = user?.uid ?? null
  const key = savedKey(kind, id)
  const [saved, setSaved] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [choosing, setChoosing] = useState(false)

  useEffect(() => {
    if (!uid) {
      setSaved(null)
      return
    }
    let live = true
    let pending = mine.get(uid)
    if (!pending) {
      pending = load(uid)
      mine.set(uid, pending)
    }
    pending.then(
      (saves) => live && setSaved(saves.items.includes(key)),
      () => {
        mine.delete(uid)
        if (live) setSaved(false)
      },
    )
    return () => {
      live = false
    }
  }, [uid, key])

  async function toggle() {
    if (!user) {
      openSignIn({ reason: 'Sign in to save items to your profile.' })
      return
    }
    setBusy(true)
    setError('')
    try {
      const current = await (mine.get(user.uid) ?? load(user.uid))
      const next = saved ? removeSaved(current, key) : addSaved(current, key)
      const api = await import('@/services/profileSaves')
      const stored = await api.saveProfileSaves(next)
      mine.set(user.uid, Promise.resolve(stored))
      setSaved(stored.items.includes(key))
      if (saved) {
        setChoosing(false)
        if (kind !== 'council') void dropAis(kind, id)
      } else {
        setChoosing(kind !== 'council')
        if (kind !== 'council') void rememberVersion(kind, id)
      }
    } catch (reason) {
      mine.delete(user.uid)
      setError(
        reason instanceof Error && /holds \d+ items/.test(reason.message)
          ? reason.message
          : 'Could not update your Bookmarks tab. Try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  const Icon = saved ? BookmarkCheck : Bookmark
  const button = (
    <button
      type="button"
      onClick={toggle}
      disabled={busy}
      aria-pressed={saved === true}
      aria-label={saved ? 'Bookmarked' : 'Bookmark'}
      title={
        explain
          ? undefined
          : saved
            ? 'Bookmarked on your profile. Press to remove it.'
            : 'Bookmark: keep a link to this on the Bookmarks tab of your profile'
      }
      className={cn(
        'inline-flex items-center justify-center rounded-full bg-surface-2 font-semibold text-fg transition duration-200 hover:-translate-y-0.5 hover:shadow-lift disabled:cursor-not-allowed disabled:opacity-50',
        compact ? 'size-9' : 'size-11',
      )}
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  )
  return (
    <span className="relative inline-flex flex-col gap-1">
      {explain ? (
        <HoverExplainer {...explainers(kind).bookmark}>{button}</HoverExplainer>
      ) : (
        button
      )}
      {choosing && kind !== 'council' && (
        <BookmarkAis kind={kind} id={id} onClose={() => setChoosing(false)} />
      )}
      {error && (
        <span role="alert" className="text-xs text-danger-text">
          {error}
        </span>
      )}
    </span>
  )
}
