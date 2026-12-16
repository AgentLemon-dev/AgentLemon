import { Link2, Lock } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { linkLabel, safeLink, type ProfileDetails } from '@/lib/profileDetails'
import { cn } from '@/components/ui'
import { ProfileAvatar, ProfileBanner } from './ProfileVisuals'

const HAND_FONT =
  'https://fonts.googleapis.com/css2?family=Patrick+Hand&display=swap'

/** The handwriting font is only needed here, so only profiles load it. */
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

function noteKind(label: string) {
  const text = label.toLowerCase()
  return text.includes('skill')
    ? 'skill'
    : text.includes('agent')
      ? 'agent'
      : text.includes('council')
        ? 'council'
        : undefined
}

/**
 * The pen wobble. Every outline in the profile header runs through this
 * filter, which is what makes the lines look drawn instead of ruled.
 */
function RoughFilter() {
  return (
    <svg width="0" height="0" aria-hidden="true" className="absolute">
      <filter id="pf-rough" x="-3%" y="-3%" width="106%" height="106%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.03"
          numOctaves="2"
          seed="4"
          result="noise"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="noise"
          scale="2.6"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </svg>
  )
}

/** Little hand-drawn sparkles next to the name. */
function Sparkles() {
  return (
    <svg
      viewBox="0 0 64 56"
      aria-hidden="true"
      className="pf-rough h-10 w-12 text-accent-fg sm:h-14 sm:w-16"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M22 6c1 10 4 14 14 16-10 2-13 6-14 16-1-10-4-14-14-16 10-2 13-6 14-16Z" />
      <path d="M50 28c.5 5 2 7 7 8-5 1-6.500 3-7 8-.5-5-2-7-7-8 5-1 6.500-3 7-8Z" />
      <path d="M10 46l5 5M15 46l-5 5" />
    </svg>
  )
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
}

/**
 * The top of every profile, yours or someone else's: banner, photo, name,
 * bio, links, the counts, and the actions that fit the viewer.
 */
export function ProfileHero({
  name,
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
  name: string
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
    <div data-own-look className="pf-sheet pf-soft p-3 pb-6 sm:p-5 sm:pb-8">
      <RoughFilter />
      <ProfileBanner
        id={details?.banner}
        className="pf-soft pf-ink-flat pf-rough h-28 sm:h-44"
      />
      <div className="px-1 sm:px-4">
        <div className="-mt-14 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 sm:-mt-20">
          <div className="relative z-10 sm:hidden">
            <ProfileAvatar
              name={name}
              googleUrl={googleUrl}
              choice={details?.avatar}
              size={104}
              ring
            />
          </div>
          <div className="relative z-10 hidden sm:block">
            <ProfileAvatar
              name={name}
              googleUrl={googleUrl}
              choice={details?.avatar}
              size={136}
              ring
            />
          </div>
          {actions && (
            <div className="flex flex-wrap items-center gap-2 sm:pb-2">
              {actions}
            </div>
          )}
        </div>

        <div className="mt-5 min-w-0">
          <div className="flex items-start gap-2">
            <h1
              tabIndex={-1}
              className="pf-hand pf-rough min-w-0 break-words text-4xl font-normal text-fg outline-none sm:text-6xl"
            >
              {name}
            </h1>
            <Sparkles />
          </div>
          <Squiggle />
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-fg-muted">
            {handle && (
              <span className="pf-hand pf-rough pf-pill pf-dashed px-3 py-0.5 text-base text-fg">
                @{handle}
              </span>
            )}
            {isPrivate && (
              <span className="pf-hand inline-flex items-center gap-1.5 text-base">
                <Lock className="size-4 shrink-0" aria-hidden="true" />
                Private account
              </span>
            )}
          </div>
        </div>

        {details?.bio && (
          <p className="pf-hand pf-tape pf-rough pf-soft pf-ink-flat mt-6 max-w-2xl rotate-[-0.6deg] whitespace-pre-line break-words bg-surface px-5 py-4 text-lg leading-snug text-fg sm:text-xl">
            {details.bio}
          </p>
        )}
        {links.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-2">
            {links.map((url) => (
              <li key={url.href} className="min-w-0">
                <a
                  href={url.href}
                  target="_blank"
                  rel="noopener noreferrer nofollow ugc"
                  className="pf-hand pf-rough pf-pill pf-dashed inline-flex max-w-full items-center gap-1.5 px-3 py-1 text-base text-fg hover:bg-surface-2"
                >
                  <Link2 className="size-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{linkLabel(url)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}

        {followCounts.length > 0 && (
          <div className="mt-5 flex flex-wrap gap-2">
            {followCounts.map((count) => (
              <span
                key={count.label}
                className="pf-hand pf-rough pf-pill pf-ink-flat bg-surface px-4 py-1 text-lg text-fg"
              >
                <span className="font-bold">
                  {count.value === null ? '–' : count.value}
                </span>{' '}
                {count.label}
              </span>
            ))}
          </div>
        )}
        {beforeActions && <div className="mt-3">{beforeActions}</div>}

        <dl
          aria-label="Items shared on this profile"
          className="mt-6 grid grid-cols-3 gap-3 sm:max-w-xl sm:gap-5"
        >
          {itemCounts.map((count) => (
            <div
              key={count.label}
              data-own-look
              data-kind={noteKind(count.label)}
              className="pf-note pf-rough pf-soft pf-ink flex min-w-0 flex-col-reverse px-3 py-3 sm:px-5 sm:py-4"
            >
              <dt className="pf-hand text-lg">{count.label}</dt>
              <dd className={cn('pf-hand text-4xl font-normal sm:text-5xl')}>
                {count.value === null
                  ? '–'
                  : `${count.value}${count.more ? '+' : ''}`}
              </dd>
            </div>
          ))}
        </dl>
        {note && <p className="mt-3 max-w-xl text-xs text-fg-muted">{note}</p>}
      </div>
    </div>
  )
}
