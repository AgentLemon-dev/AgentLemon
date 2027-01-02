import { useEffect, useState } from 'react'
import type { ProfileDetails } from '@/lib/profileDetails'
import { CoveredPicture, PictureTakedowns } from './PictureModeration'
import { ProfileAvatar, ProfileBanner } from './ProfileVisuals'
import { usePictures } from './usePictures'

export function ReportedProfilePictures({
  handle,
  viewer,
  onAction,
}: {
  handle: string
  viewer: string
  onAction: () => void
}) {
  const [result, setResult] = useState<
    | { kind: 'loading' | 'unavailable' | 'error' }
    | {
        kind: 'ready'
        owner: string
        name: string
        googleUrl: string | null
        details: ProfileDetails | null
      }
  >({ kind: 'loading' })

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const { getProfileByHandle } = await import('@/services/profiles')
        const profile = await getProfileByHandle(handle)
        if (!profile) {
          if (active) setResult({ kind: 'unavailable' })
          return
        }
        const { getProfileDetails } = await import('@/services/profileDetails')
        const details = await getProfileDetails(profile.uid).catch(() => null)
        if (active)
          setResult({
            kind: 'ready',
            owner: profile.uid,
            name: profile.display_name,
            googleUrl: details?.photoHidden ? null : profile.avatar_url,
            details,
          })
      } catch {
        if (active) setResult({ kind: 'error' })
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [handle])

  const owner = result.kind === 'ready' ? result.owner : undefined
  const pictures = usePictures(owner, viewer, 0)

  if (result.kind === 'loading') return <p role="status">Loading profile…</p>
  if (result.kind === 'unavailable')
    return <p>This profile is no longer available.</p>
  if (result.kind !== 'ready')
    return <p role="alert">Could not load the profile. Refresh to try again.</p>

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <CoveredPicture
          kind="photo"
          picture={pictures.photo}
          className="size-24 shrink-0 rounded-full border border-line"
        >
          <ProfileAvatar
            name={result.name}
            googleUrl={result.googleUrl}
            choice={result.details?.avatar}
            uploaded={pictures.photo.url}
            loading={pictures.photo.loading}
            size={96}
          />
        </CoveredPicture>
        <div className="w-full max-w-md sm:flex-1">
          <CoveredPicture
            kind="banner"
            picture={pictures.banner}
            className="h-24 rounded-xl border border-line"
          >
            <ProfileBanner
              id={result.details?.banner}
              uploaded={pictures.banner.url}
              loading={pictures.banner.loading}
              className="h-24 rounded-xl border border-line"
            />
          </CoveredPicture>
        </div>
      </div>
      <PictureTakedowns
        owner={result.owner}
        pictures={pictures}
        onAction={onAction}
      />
    </>
  )
}
