import { useEffect, useState } from 'react'
import { avatarPreset, bannerPreset, GOOGLE_AVATAR } from '@/lib/profilePresets'
import { cn } from '@/components/ui'
import { decodePicture } from './usePictures'

/** The cover strip at the top of a profile. */
export function ProfileBanner({
  id,
  uploaded,
  className,
  loading = false,
}: {
  id: string | null | undefined
  uploaded?: string
  className?: string
  loading?: boolean
}) {
  const preset = bannerPreset(id)
  // data-own-look keeps the theme's card rule (a flat background) off the
  // banner; without it every banner turned into a blank card.
  return (
    <div
      aria-hidden="true"
      data-own-look
      data-picture-state={uploaded ? 'upload' : loading ? 'loading' : 'preset'}
      // The themes square every child, so the frame has to clip an uploaded
      // picture to its own rounded corners.
      className={cn('w-full overflow-hidden', className)}
      style={{
        background:
          uploaded || loading ? 'var(--lm-surface-2)' : preset.background,
      }}
    >
      {uploaded && (
        <div
          className="h-full w-full bg-cover bg-center"
          style={{
            backgroundImage: `url("${uploaded}")`,
            borderRadius: 'inherit',
          }}
        />
      )}
    </div>
  )
}

export function AvatarGlyph({ id, size }: { id: string; size: number }) {
  const preset = avatarPreset(id)
  if (!preset) return null
  return (
    <span
      aria-hidden="true"
      data-avatar
      className="grid shrink-0 place-items-center rounded-full"
      style={{ width: size, height: size, background: preset.background }}
    >
      <svg
        viewBox="0 0 24 24"
        width={size * 0.5}
        height={size * 0.5}
        fill="none"
        stroke={preset.ink}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={preset.path} />
      </svg>
    </span>
  )
}

/**
 * The profile picture: the Google photo when the person chose it and has one,
 * a preset when they picked one, otherwise their first initial.
 */
export function ProfileAvatar({
  name,
  uploaded,
  googleUrl,
  choice,
  size,
  ring = false,
  loading = false,
}: {
  name: string
  uploaded?: string
  googleUrl: string | null
  choice: string | null | undefined
  size: number
  /** A ring in the page color, for sitting on top of the banner. */
  ring?: boolean
  loading?: boolean
}) {
  const [google, setGoogle] = useState<{ url: string; loaded: boolean }>()
  const wanted = choice ?? GOOGLE_AVATAR
  const external =
    !uploaded &&
    !loading &&
    wanted === GOOGLE_AVATAR &&
    googleUrl &&
    /^https:\/\//.test(googleUrl)
      ? googleUrl
      : undefined
  useEffect(() => {
    if (!external) return
    let active = true
    void decodePicture(external, false).then(
      () => {
        if (active) setGoogle({ url: external, loaded: true })
      },
      () => {
        if (active) setGoogle({ url: external, loaded: false })
      },
    )
    return () => {
      active = false
    }
  }, [external])

  const photo =
    uploaded ??
    (google?.url === external && google?.loaded ? external : undefined)
  const frame = ring ? 'pf-avatar-ring' : ''
  if (photo)
    return (
      <img
        src={photo}
        alt=""
        referrerPolicy="no-referrer"
        data-avatar
        data-picture-state={uploaded ? 'upload' : 'google'}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={cn('shrink-0 rounded-full object-cover', frame)}
      />
    )
  if (loading || (external && google?.url !== external))
    return (
      <span
        aria-hidden="true"
        data-avatar
        data-picture-state="loading"
        style={{ width: size, height: size }}
        className={cn('inline-block shrink-0 rounded-full bg-surface-2', frame)}
      />
    )
  if (avatarPreset(wanted))
    return (
      <span
        data-avatar
        data-picture-state="preset"
        className={cn('inline-flex rounded-full', frame)}
      >
        <AvatarGlyph id={wanted} size={size} />
      </span>
    )
  return (
    <span
      aria-hidden="true"
      data-avatar
      data-picture-state="preset"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      className={cn(
        'grid shrink-0 place-items-center rounded-full bg-accent font-semibold uppercase text-accent-ink',
        frame,
      )}
    >
      {name.trim().charAt(0) || '?'}
    </span>
  )
}
