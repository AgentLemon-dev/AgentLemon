import { routeTitle, type Route, type RouteName } from '../router/routes'

/**
 * What Google Analytics may be told about a page. Pure, and strict: the
 * browser's own address and title are never used, because a private council,
 * stack or item puts its name in both. Usernames, search words and room names
 * are left out too.
 */
export type ItemKind = 'agent' | 'skill' | 'council'

export interface AnalyticsPage {
  path: string
  title: string
}

const FOLDERS: Record<ItemKind, string> = {
  agent: '/agents',
  skill: '/skills',
  council: '/councils',
}

/** The item a page shows, if its id could be in the public files. */
export function publicItemOf(
  route: Route,
  search: string,
): { kind: ItemKind; id: string } | null {
  const id = route.params.id
  if (!id) return null
  if (route.name === 'agents') return { kind: 'agent', id }
  if (route.name === 'skill') return { kind: 'skill', id }
  if (route.name === 'council') {
    // ?mine and ?shared open someone's own copy, not the public council.
    const query = new URLSearchParams(search)
    if (query.has('mine') || query.has('shared')) return null
    return { kind: 'council', id }
  }
  return null
}

/**
 * Every page is sorted here, so a new one does not compile until someone
 * decides. A string is the fixed path to send, `item` depends on whether the
 * item is public, and `null` is never counted.
 */
const SENT: Record<RouteName, string | { item: ItemKind } | null> = {
  home: '/',
  agents: { item: 'agent' },
  search: '/search',
  about: '/about',
  me: '/me',
  settings: '/settings',
  'find-people': '/find-people',
  connections: '/connections',
  studio: '/studio',
  rooms: '/rooms',
  room: '/rooms',
  profile: '/u/profile',
  councils: '/councils',
  council: { item: 'council' },
  'council-member': '/councils/member',
  stacks: '/stacks',
  'stack-settings': '/stacks/settings',
  skills: '/skills',
  'skill-upload': '/skills/new',
  skill: { item: 'skill' },
  enterprise: '/enterprise',
  'bug-report': '/report-bug',
  'content-report': '/report-content',
  terms: '/terms',
  privacy: '/privacy',
  suggestions: '/suggestions',
  academy: '/academy',
  'not-found': '/not-found',
  // The AI app's approval page carries sign-in values in its address.
  connect: null,
  // Admin pages.
  review: null,
  'demo-requests': null,
  'bug-reports': null,
  'content-reports': null,
}

/** Pages whose browser title holds a name that must not be sent. */
const SAFE_TITLES: Partial<Record<RouteName, string>> = {
  profile: 'A profile',
  'council-member': 'Council member',
  'stack-settings': 'Stack settings',
}

/** The address and title to send, or null when the page is not counted. */
export function analyticsPage(
  route: Route,
  itemIsPublic: boolean,
): AnalyticsPage | null {
  const sent = SENT[route.name]
  if (sent === null) return null
  if (typeof sent === 'string')
    return { path: sent, title: SAFE_TITLES[route.name] ?? routeTitle(route) }
  const folder = FOLDERS[sent.item]
  const id = route.params.id
  // `/agents` is both the list and, with an id, one agent's card.
  if (!id) return { path: folder, title: routeTitle(route) }
  return itemIsPublic
    ? { path: `${folder}/${encodeURIComponent(id)}`, title: id }
    : { path: `${folder}/not-public`, title: 'Not public' }
}

/** The other site's origin only; empty for our own pages and odd values. */
export function outsideReferrer(referrer: string, origin: string): string {
  try {
    const from = new URL(referrer)
    if (!/^https?:$/.test(from.protocol) || from.origin === origin) return ''
    return `${from.origin}/`
  } catch {
    return ''
  }
}
