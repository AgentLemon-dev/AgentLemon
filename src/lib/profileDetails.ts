import {
  DEFAULT_BANNER,
  GOOGLE_AVATAR,
  isAvatarChoice,
  isBannerId,
} from './profilePresets'

/**
 * What a person adds to their profile beyond name and handle. Stored in its
 * own document, `profile_details/{uid}`, so no field is added to `users`.
 */
export interface ProfileDetails {
  bio: string
  /** Up to four https links, shown under the bio. */
  links: string[]
  /** A banner preset id. */
  banner: string
  /** `google` for the sign-in photo, or an avatar preset id. */
  avatar: string
  /** Set on reads only: the banner and photo choice exist but are closed to you. */
  photoHidden?: boolean
}

export const BIO_MAX = 240
export const LINKS_MAX = 4
export const LINK_MAX = 200

export const EMPTY_DETAILS: ProfileDetails = {
  bio: '',
  links: [],
  banner: DEFAULT_BANNER,
  avatar: GOOGLE_AVATAR,
}

/** A link we are willing to render: https only, no credentials. */
export function safeLink(raw: string): URL | null {
  const text = raw.trim()
  if (!text || text.length > LINK_MAX) return null
  try {
    const url = new URL(
      /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`,
    )
    if (url.protocol !== 'https:' || url.username || url.password) return null
    if (!url.hostname.includes('.')) return null
    return url
  } catch {
    return null
  }
}

/** The text a link shows: host and path without the scheme or a trailing slash. */
export function linkLabel(url: URL): string {
  const path = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '')
  return `${url.hostname.replace(/^www\./, '')}${path}`
}

/** Normalises input before it is stored. Throws a message fit to show. */
export function checkDetails(input: ProfileDetails): ProfileDetails {
  const bio = input.bio.trim()
  if (bio.length > BIO_MAX)
    throw new Error(`Bio can be up to ${BIO_MAX} characters.`)
  const links: string[] = []
  for (const raw of input.links) {
    if (!raw.trim()) continue
    const url = safeLink(raw)
    if (!url)
      throw new Error(`"${raw.trim()}" is not a link that starts with https.`)
    links.push(url.href)
  }
  if (links.length > LINKS_MAX) throw new Error(`Add up to ${LINKS_MAX} links.`)
  if (!isBannerId(input.banner)) throw new Error('Pick a banner from the list.')
  if (!isAvatarChoice(input.avatar))
    throw new Error('Pick a photo from the list.')
  return { bio, links, banner: input.banner, avatar: input.avatar }
}

/** Reads a stored document defensively; anything odd becomes the default. */
export function parseDetails(
  data: Record<string, unknown> | undefined,
): ProfileDetails {
  if (!data) return EMPTY_DETAILS
  const links = Array.isArray(data.links)
    ? data.links
        .filter((link): link is string => typeof link === 'string')
        .filter((link) => safeLink(link))
        .slice(0, LINKS_MAX)
    : []
  return {
    bio: typeof data.bio === 'string' ? data.bio.slice(0, BIO_MAX) : '',
    links,
    banner: isBannerId(data.banner) ? data.banner : DEFAULT_BANNER,
    avatar: isAvatarChoice(data.avatar) ? data.avatar : GOOGLE_AVATAR,
  }
}
