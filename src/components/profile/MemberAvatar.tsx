import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import type { AuthUser } from '@/lib/auth'
import type { ProfileDetails } from '@/lib/profileDetails'
import { avatarPreset } from '@/lib/profilePresets'
import { ProfileAvatar } from './ProfileVisuals'
import { useOwnerPictures, usePictures } from './usePictures'

export function OwnProfileAvatar({
  user,
  size,
}: {
  user: AuthUser
  size: number
}) {
  const owner = useOwnerPictures()
  const picture = owner?.pictures.photo
  const choice = owner?.details?.avatar
  const usesInitial = Boolean(avatarPreset(choice))
  return (
    <ProfileAvatar
      name={
        usesInitial
          ? (owner?.displayName ?? user.displayName)
          : user.displayName || user.email
      }
      choice={choice}
      googleUrl={user.avatarUrl}
      uploaded={picture?.url}
      loading={
        owner?.details == null ||
        picture?.loading ||
        (usesInitial && owner.displayName === undefined)
      }
      size={size}
    />
  )
}

type Appearance = {
  name?: string
  googleUrl: string | null
  details: ProfileDetails | null
}

const reads = new Map<string, Promise<Appearance>>()

function readAppearance(key: string, uid: string) {
  let pending = reads.get(key)
  if (!pending) {
    pending = Promise.all([
      import('@/services/profiles'),
      import('@/services/profileDetails'),
    ])
      .then(async ([profiles, appearance]) => {
        const [user, details] = await Promise.all([
          profiles.getProfile(uid),
          appearance.getProfileDetails(uid).catch(() => null),
        ])
        return {
          name: user?.display_name,
          googleUrl: details?.photoHidden ? null : (user?.avatar_url ?? null),
          details,
        }
      })
      .finally(() => {
        // People can have several messages on screen at once.
        window.setTimeout(() => reads.delete(key), 60_000)
      })
    reads.set(key, pending)
  }
  return pending
}

export function MemberAvatar({
  uid,
  name,
  size,
}: {
  uid: string
  name: string
  size: number
}) {
  const { user, status } = useAuth()
  const viewer = user?.uid
  const mine = uid === viewer
  const key = viewer && !mine ? `${viewer}/${uid}` : undefined
  const pictures = usePictures(uid, viewer, undefined, true)
  const [result, setResult] = useState<{
    key: string
    value: Appearance | null
  }>()
  useEffect(() => {
    if (!key) return
    let active = true
    void readAppearance(key, uid).then(
      (value) => {
        if (active) setResult({ key, value })
      },
      () => {
        if (active) setResult({ key, value: null })
      },
    )
    return () => {
      active = false
    }
  }, [key, uid])

  if (mine && user) return <OwnProfileAvatar user={user} size={size} />
  const appearance = result?.key === key ? result?.value : undefined
  const choice = appearance?.details?.avatar
  return (
    <ProfileAvatar
      name={appearance?.name ?? (avatarPreset(choice) ? '' : name)}
      choice={choice}
      googleUrl={appearance?.googleUrl ?? null}
      uploaded={pictures.photo.url}
      loading={
        status === 'restoring' ||
        pictures.photo.loading ||
        (!!key && appearance === undefined)
      }
      size={size}
    />
  )
}
