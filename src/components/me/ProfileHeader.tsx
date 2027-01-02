import { useCompanyOff } from '@/lib/companyLimits'
import { ExternalLink, Pencil, Settings } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { EditProfileDialog } from '@/components/profile/EditProfileDialog'
import { ProfileHero, type HeroCount } from '@/components/profile/ProfileHero'
import { useOwnerPictures, usePictures } from '@/components/profile/usePictures'
import { rememberProfile } from '@/components/profile/profileMemory'
import { primaryButton, secondaryButton } from '@/components/studio/parts'
import { EMPTY_DETAILS } from '@/lib/profileDetails'
import { avatarPreset } from '@/lib/profilePresets'
import { Link } from '@/router/Router'

type Load =
  | { kind: 'loading' }
  | { kind: 'error' }
  | {
      kind: 'ready'
      handle: string | null
      displayName: string | null
      isPrivate: boolean
      followers: number | null
      following: number | null
    }

/**
 * The top of the signed-in user's own profile: photo, name, handle, follower
 * and following counts, and the privacy state. Reads only the user's own
 * records and stores nothing new.
 */
export function ProfileHeader({ itemCounts }: { itemCounts: HeroCount[] }) {
  const { user } = useAuth()
  const uid = user?.uid ?? null
  const owner = useOwnerPictures()
  const pictures = usePictures(user?.uid, user?.uid)
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const profileOff = useCompanyOff('profile')
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    if (!uid) return
    let live = true
    ;(async () => {
      const [profiles, follows] = await Promise.all([
        import('@/services/profiles'),
        import('@/services/follows'),
      ])
      const [profile, isPrivate, followers, following] = await Promise.all([
        profiles.getProfile(uid),
        follows.isAccountPrivate(uid).catch(() => false),
        follows.countFollowers(uid).catch(() => null),
        follows.countFollowing().catch(() => null),
      ])
      if (profile) rememberProfile(uid, profile.handle)
      if (live)
        setLoad({
          kind: 'ready',
          handle: profile?.handle ?? null,
          displayName: profile?.display_name ?? null,
          isPrivate,
          followers,
          following,
        })
    })().catch(() => live && setLoad({ kind: 'error' }))
    return () => {
      live = false
    }
  }, [uid])

  if (!user) return null
  const ready = load.kind === 'ready' ? load : null
  const displayName =
    owner?.displayName || ready?.displayName || user.displayName
  const name = displayName || ready?.handle || 'Your profile'
  const avatarName = avatarPreset(owner?.details?.avatar) ? displayName : name
  const avatar =
    user.avatarUrl && /^https:\/\//.test(user.avatarUrl) ? user.avatarUrl : null

  return (
    <>
      <ProfileHero
        pictures={pictures}
        hidePictureStatus={editing}
        name={name}
        avatarName={avatarName}
        handle={ready?.handle ?? null}
        isPrivate={ready?.isPrivate}
        googleUrl={avatar}
        details={owner?.details ?? null}
        loadingDetails={owner?.details == null}
        itemCounts={itemCounts}
        followCounts={[
          {
            label: ready?.followers === 1 ? 'follower' : 'followers',
            value: ready?.followers ?? null,
            to: '/connections?tab=followers',
          },
          {
            label: 'following',
            value: ready?.following ?? null,
            to: '/connections?tab=following',
            plus: { to: '/find-people', label: 'Find people' },
          },
        ]}
        actions={
          <>
            {ready && owner?.details !== undefined && !profileOff && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className={primaryButton}
              >
                <Pencil className="size-4" aria-hidden="true" />
                Edit profile
              </button>
            )}
            {ready?.handle && (
              <Link to={`/u/${ready.handle}`} className={secondaryButton}>
                <ExternalLink className="size-4" aria-hidden="true" />
                View as a visitor
              </Link>
            )}
            <Link to="/settings" className={secondaryButton}>
              <Settings className="size-4" aria-hidden="true" />
              Settings
            </Link>
          </>
        }
        note={
          load.kind === 'error' ? (
            'Could not load your follower counts. Try again later.'
          ) : load.kind === 'ready' && !ready?.handle ? (
            <>
              You have not chosen a username yet. Pick one in Settings to get a
              public profile.
            </>
          ) : (
            'Counts include your private and friends-only items. Visitors see only what they can open.'
          )
        }
      />
      {editing && ready && owner && (
        <EditProfileDialog
          pictures={pictures}
          initial={owner.details ?? EMPTY_DETAILS}
          name={displayName}
          googleUrl={avatar}
          onClose={() => setEditing(false)}
          onSaved={(details) => {
            owner.setDetails(details)
            setEditing(false)
          }}
        />
      )}
    </>
  )
}
