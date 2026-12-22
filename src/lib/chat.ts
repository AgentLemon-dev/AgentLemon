import { homeItemLink, type HomeItem, type HomeItemKind } from './homeFeed'

export const CHAT_PAGE_SIZE = 50
export const MAX_MESSAGE_LENGTH = 1000
export const MAX_CHAT_ITEMS = 3
export const MAX_SLOW_MODE = 3600
export const CHAT_DEFAULTS = {
  follower_threshold: 1000,
  non_public_room_member_cap: 250,
  default_slow_mode_seconds: 5,
}

export const PREMADE_ROOMS = [
  {
    id: 'general',
    name: 'General',
    description: 'Meet other members and talk about AgentLemon.',
  },
  {
    id: 'finance-markets',
    name: 'Finance & Markets',
    description: 'Compare market research, finance workflows, and tools.',
  },
  {
    id: 'study',
    name: 'Study',
    description: 'Share study methods, resources, and what you are learning.',
  },
  {
    id: 'career',
    name: 'Career',
    description: 'Talk about career changes, applications, and interviews.',
  },
  {
    id: 'coding',
    name: 'Coding',
    description: 'Discuss projects, programming questions, and coding tools.',
  },
  {
    id: 'show-tell',
    name: 'Show & Tell',
    description: 'Share a project or workflow you built and what you learned.',
  },
] as const

export const CHAT_REPORT_REASONS = {
  spam: 'Spam',
  harmful: 'Harmful content',
  misleading: 'Misleading content',
  other: 'Other',
} as const

export type ChatReportReason = keyof typeof CHAT_REPORT_REASONS
export type ChatSettings = typeof CHAT_DEFAULTS
export type ChatItemRef = { kind: HomeItemKind; id: string }
export const chatItemKey = ({ kind, id }: ChatItemRef) => `${kind}:${id}`
export const chatSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
// Matches the edge class in firestore.rules: whitespace, plus invisible
// characters (zero-width, soft hyphen, direction marks) that would otherwise
// let a blank-looking message through.
const CHAT_EDGE =
  /^[\s\p{Z}\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]+|[\s\p{Z}\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]+$/gu
export const trimChatText = (text: string) => text.replace(CHAT_EDGE, '')
export const CHAT_LINK_REL = 'noopener noreferrer nofollow ugc'

type ChatLink = {
  text: string
  href: string
  domain?: string
  item?: ChatItemRef
}
type ChatPart = string | ChatLink
const site = 'https://agentlemon.dev'
// Both addresses serve the same site, so links to either open in the app.
const SITE_HOSTS = new Set(['agentlemon.dev', 'agentlemon.web.app'])

function parseLink(text: string): ChatLink | null {
  if (text.includes('\\')) return null
  let url: URL
  try {
    url = new URL(text, site)
  } catch {
    return null
  }
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password
  )
    return null
  const internal = SITE_HOSTS.has(url.hostname) && url.port === ''
  if (!internal) return { text, href: url.href, domain: url.host }
  if (url.pathname.startsWith('//')) return null

  const path = /^(?:\/(agents|skills|councils)\/([a-z0-9-]+))\/?$/.exec(
    url.pathname,
  )
  const agent =
    url.pathname === '/agents' ? url.searchParams.get('agent') : null
  const id = path?.[2] ?? agent
  if (id && id.length <= MAX_MESSAGE_LENGTH && chatSlug.test(id)) {
    const kind = (path?.[1].slice(0, -1) ?? 'agent') as HomeItemKind
    return { text, href: homeItemLink(kind, id), item: { kind, id } }
  }
  return { text, href: `${url.pathname}${url.search}${url.hash}` }
}

/** Split plain text into link tokens without dropping whitespace or punctuation. */
export function chatParts(text: string): ChatPart[] {
  const parts: ChatPart[] = []
  let cursor = 0
  for (const match of text.matchAll(
    /(^|[\s([{"'])(https?:\/\/[^\s<>"']+|\/(?!\/)[^\s<>"']+)/giu,
  )) {
    const start = match.index + match[1].length
    let label = match[2].replace(/[.,!?;:]+$/u, '')
    for (const [open, close] of [
      ['(', ')'],
      ['[', ']'],
      ['{', '}'],
    ]) {
      while (
        label.endsWith(close) &&
        label.split(close).length > label.split(open).length
      )
        label = label.slice(0, -1)
    }
    const link = label ? parseLink(label) : null
    if (!link) continue
    if (cursor < start) parts.push(text.slice(cursor, start))
    parts.push(link)
    cursor = start + label.length
  }
  if (cursor < text.length) parts.push(text.slice(cursor))
  return parts
}

export function chatItemRefs(
  text: string,
  published: ReadonlySet<string>,
): ChatItemRef[] {
  const refs = new Map<string, ChatItemRef>()
  for (const part of chatParts(text)) {
    if (typeof part === 'string' || !part.item) continue
    const key = chatItemKey(part.item)
    if (published.has(key)) refs.set(key, part.item)
    if (refs.size === MAX_CHAT_ITEMS) break
  }
  return [...refs.values()]
}

export type ChatShareFilter = 'all' | HomeItemKind
export const CHAT_SHARE_RESULTS = 30

/** Public catalog items that match a share-picker search, best likes first. */
export function searchChatShareItems(
  items: Iterable<HomeItem>,
  query: string,
  filter: ChatShareFilter,
): HomeItem[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean)
  return [...items]
    .filter(
      (item) =>
        (filter === 'all' || item.kind === filter) &&
        words.every((word) =>
          `${item.name} ${item.id} ${item.description} ${item.authorHandle}`
            .toLowerCase()
            .includes(word),
        ),
    )
    .sort((a, b) => b.likes - a.likes || a.name.localeCompare(b.name))
    .slice(0, CHAT_SHARE_RESULTS)
}

/** Add an item's link to the draft on its own line, so it renders as a card. */
export function appendChatItemLink(text: string, item: HomeItem): string {
  const link = homeItemLink(item.kind, item.id)
  const base = text.replace(/\s+$/u, '')
  return base ? `${base}\n${link}` : link
}
