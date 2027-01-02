import { Link2, Lock, Plus } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { Notice } from '@/components/studio/parts'
import { Link } from '@/router/Router'
import { PICTURE_PRIVATE_PREVIEW } from '@/lib/pictureFormat'
import { linkLabel, safeLink, type ProfileDetails } from '@/lib/profileDetails'
import { CoveredPicture } from './PictureModeration'
import type { ProfilePictures } from './usePictures'
import { ProfileAvatar, ProfileBanner } from './ProfileVisuals'

const HAND_FONT = '/assets/fonts/v1/patrick-hand.css'
const BANNER_FRAME = 'pf-round-md h-28 border border-line sm:h-[17.625rem]'

/** The handwriting font is only needed on profiles, so only they load it. */
function useHandFont() {
  useEffect(() => {
    for (const link of document.head.querySelectorAll('link[rel="stylesheet"]'))
      if (link.getAttribute('href') === HAND_FONT) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = HAND_FONT
    document.head.appendChild(link)
  }, [])
}

/** A hand-drawn underline in the theme's accent color. */
function Squiggle() {
  return (
    <svg
      viewBox="0 0 220 14"
      aria-hidden="true"
      className="mt-1 h-3.5 w-40 text-accent-fg sm:w-56"
      fill="none"
      stroke="currentColor"
      strokeWidth="3.5"
      strokeLinecap="round"
    >
      <path d="M4 8c14-8 24 6 40-1s24-6 40 0 26 5 42-2 28-4 44 1 26 3 42-2" />
    </svg>
  )
}

export interface HeroCount {
  label: string
  /** Null shows a dash: not loaded, or hidden from this visitor. */
  value: number | null
  /** True when more may exist than were counted. */
  more?: boolean
  /** Makes the count a link, for example to the follower list. */
  to?: string
  /** A small + button after the count, with its label and target. */
  plus?: { to: string; label: string }
}

/**
 * The top of every profile, yours or someone else's: banner, photo, name,
 * bio, links, the counts, and the actions that fit the viewer.
 */
export function ProfileHero({
  pictures,
  hidePictureStatus,
  loadingDetails,
  name,
  avatarName = name,
  handle,
  isPrivate = false,
  googleUrl,
  details,
  itemCounts,
  followCounts,
  actions,
  beforeActions,
  note,
}: {
  pictures: ProfilePictures
  hidePictureStatus?: boolean
  loadingDetails?: boolean
  name: string
  avatarName?: string
  handle: string | null
  isPrivate?: boolean
  googleUrl: string | null
  details: ProfileDetails | null
  itemCounts: HeroCount[]
  followCounts: HeroCount[]
  actions?: ReactNode
  /** Rendered under the follower counts, for example a follow note. */
  beforeActions?: ReactNode
  note?: ReactNode
}) {
  useHandFont()
  const links = (details?.links ?? [])
    .map((link) => safeLink(link))
    .filter((link): link is URL => link !== null)
  return (
    <div className="pf-hand">
      <CoveredPicture
        kind="banner"
        picture={pictures.banner}
        className={BANNER_FRAME}
      >
        <ProfileBanner
          uploaded={pictures.banner.url}
          loading={loadingDetails || pictures.banner.loading}
          id={details?.banner}
          className={BANNER_FRAME}
        />
      </CoveredPicture>
      <div className="px-2 sm:px-6">
        <div className="-mt-12 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 sm:-mt-16">
          <CoveredPicture
            kind="photo"
            picture={pictures.photo}
            className="pf-avatar-ring size-24 shrink-0 rounded-full sm:size-32"
          >
            <div className="sm:hidden">
              <ProfileAvatar
                uploaded={pictures.photo.url}
                loading={loadingDetails || pictures.photo.loading}
                name={avatarName}
                googleUrl={googleUrl}
                choice={details?.avatar}
                size={96}
                ring
              />
            </div>
            <div className="hidden sm:block">
              <ProfileAvatar
                uploaded={pictures.photo.url}
                loading={loadingDetails || pictures.photo.loading}
                name={avatarName}
                googleUrl={googleUrl}
                choice={details?.avatar}
                size={128}
                ring
              />
            </div>
          </CoveredPicture>
          {actions && (
            <div className="relative flex flex-wrap items-center gap-2 sm:pb-2">
              {actions}
            </div>
          )}
        </div>

        {!hidePictureStatus &&
          (pictures.problems?.photo || pictures.problems?.banner) && (
            // Next to the pictures, where someone sees one disappear.
            <div className="mt-4 max-w-2xl">
              <Notice tone="error" role="status">
                {pictures.problems.photo && <p>{pictures.problems.photo}</p>}
                {pictures.problems.banner && <p>{pictures.problems.banner}</p>}
              </Notice>
            </div>
          )}

        <div className="mt-4 min-w-0">
          <h1
            tabIndex={-1}
            className="break-words text-4xl font-normal text-fg outline-none sm:text-5xl"
          >
            {name}
          </h1>
          <Squiggle />
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-fg-muted">
            {handle && <span className="font-mono">@{handle}</span>}
            {isPrivate && (
              <span className="inline-flex items-center gap-1.5">
                <Lock className="size-4 shrink-0" aria-hidden="true" />
                Private account
              </span>
            )}
          </div>
        </div>

        {details?.bio && (
          <p className="mt-4 max-w-2xl whitespace-pre-line break-words text-xl leading-snug text-fg">
            {details.bio}
          </p>
        )}
        {links.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-base">
            {links.map((url) => (
              <li key={url.href} className="min-w-0">
                <a
                  href={url.href}
                  target="_blank"
                  rel="noopener noreferrer nofollow ugc"
                  className="inline-flex max-w-full items-center gap-1.5 font-medium text-accent-fg underline-offset-4 hover:underline"
                >
                  <Link2 className="size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{linkLabel(url)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}

        {followCounts.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-lg text-fg-muted">
            {followCounts.map((count) => {
              const body = (
                <>
                  <span className="font-semibold text-fg">
                    {count.value === null ? '–' : count.value}
                  </span>{' '}
                  {count.label}
                </>
              )
              return (
                <span
                  key={count.label}
                  className="inline-flex items-center gap-1.5"
                >
                  {count.to ? (
                    <Link
                      to={count.to}
                      className="rounded-md hover:text-fg hover:underline underline-offset-4"
                    >
                      {body}
                    </Link>
                  ) : (
                    <span>{body}</span>
                  )}
                  {count.plus && (
                    <Link
                      to={count.plus.to}
                      aria-label={count.plus.label}
                      title={count.plus.label}
                      className="inline-flex size-6 items-center justify-center rounded-full bg-surface-2 text-fg hover:bg-surface"
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                    </Link>
                  )}
                </span>
              )
            })}
          </div>
        )}
        {beforeActions && <div className="mt-3">{beforeActions}</div>}

        <dl
          aria-label="Items shared on this profile"
          className="mt-5 grid grid-cols-3 gap-4 pf-round-md rounded-3xl bg-surface p-5 sm:max-w-xl sm:p-6"
        >
          {itemCounts.map((count) => (
            <div key={count.label} className="flex min-w-0 flex-col-reverse">
              <dt className="text-base text-fg-muted">{count.label}</dt>
              <dd className="text-3xl font-normal text-fg sm:text-4xl">
                {count.value === null
                  ? '–'
                  : `${count.value}${count.more ? '+' : ''}`}
              </dd>
            </div>
          ))}
        </dl>
        {!hidePictureStatus &&
          (pictures.photo.private ||
            pictures.banner.private ||
            pictures.job.notice) && (
            <div role="status" className="mt-3 text-sm">
              {(pictures.photo.private || pictures.banner.private) && (
                <p>{PICTURE_PRIVATE_PREVIEW}</p>
              )}
              {pictures.job.notice && (
                <p>Your {pictures.job.notice} was removed.</p>
              )}
            </div>
          )}
        {note && <p className="mt-2 max-w-xl text-xs text-fg-muted">{note}</p>}
      </div>
    </div>
  )
}
