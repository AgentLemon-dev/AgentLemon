import { useState } from 'react'
import { avatarPreset, bannerPreset, GOOGLE_AVATAR } from '@/lib/profilePresets'
import { cn } from '@/components/ui'

/** The cover strip at the top of a profile. The preset stays underneath if loading fails. */
export function ProfileBanner({
  id,
  uploaded,
  className,
}: {
  id: string | null | undefined
  uploaded?: string
  className?: string
}) {
  const preset = bannerPreset(id)
  // data-own-look keeps the theme's card rule (a flat background) off the
  // banner; without it every banner turned into a blank card.
  return (
    <div
      aria-hidden="true"
      data-own-look
      // The themes square every child, so the frame has to clip an uploaded
      // picture to its own rounded corners.
      className={cn('w-full overflow-hidden', className)}
      style={{ background: preset.background }}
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
}: {
  name: string
  uploaded?: string
  googleUrl: string | null
  choice: string | null | undefined
  size: number
  /** A ring in the page color, for sitting on top of the banner. */
  ring?: boolean
}) {
  const [failed, setFailed] = useState<string>()
  const wanted = choice ?? GOOGLE_AVATAR
  const photo =
    uploaded ??
    (wanted === GOOGLE_AVATAR && googleUrl && /^https:\/\//.test(googleUrl)
      ? googleUrl
      : null)
  const frame = ring ? 'pf-avatar-ring' : ''
  if (photo && failed !== photo)
    return (
      <img
        src={photo}
        alt=""
        referrerPolicy="no-referrer"
        data-avatar
        onError={() => setFailed(photo)}
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={cn('shrink-0 rounded-full object-cover', frame)}
      />
    )
  if (avatarPreset(wanted))
    return (
      <span data-avatar className={cn('inline-flex rounded-full', frame)}>
        <AvatarGlyph id={wanted} size={size} />
      </span>
    )
  return (
    <span
      aria-hidden="true"
      data-avatar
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
