import { displayAuthorHandle } from '../lib/authorBranding'
/**
 * The site's route table. Pure: no React and no DOM, so tests import it
 * directly. Static files (`/catalog.json`, `/llms.txt`, `/mcp/*`) are served by
 * Hosting before the SPA rewrite and never reach this table.
 */
import {
  agentIdSchema,
  authorHandleSchema,
  versionSchema,
} from '../lib/manifestSchema'

export type RouteName =
  | 'home'
  | 'agents'
  | 'search'
  | 'about'
  | 'me'
  | 'settings'
  | 'connect'
  | 'find-people'
  | 'connections'
  | 'studio'
  | 'review'
  | 'rooms'
  | 'room'
  | 'profile'
  | 'councils'
  | 'council'
  | 'council-member'
  | 'stacks'
  | 'stack-settings'
  | 'skills'
  | 'skill-upload'
  | 'skill'
  | 'enterprise'
  | 'demo-requests'
  | 'bug-report'
  | 'bug-reports'
  | 'content-report'
  | 'content-reports'
  | 'terms'
  | 'privacy'
  | 'suggestions'
  | 'academy'
  | 'not-found'

export interface Route {
  name: RouteName
  /** `handle` for `profile`, `id` for `skill`. Empty for every other route. */
  params: Record<string, string>
}

/**
 * Pages that need an account. They render through RequireAccount. `settings`
 * is not here: its Appearance section is open to everyone, and only the
 * account sections below it ask for sign-in.
 */
export const SIGNED_IN_ROUTES: readonly RouteName[] = [
  'me',
  'find-people',
  'connections',
  'studio',
  'review',
  'rooms',
  'room',
  'skill-upload',
  'suggestions',
  'stacks',
  'stack-settings',
  'bug-reports',
  'content-reports',
]

const STATIC: Record<string, RouteName> = {
  '/': 'home',
  '/agents': 'agents',
  '/search': 'search',
  '/about': 'about',
  '/index.html': 'home',
  '/me': 'me',
  '/settings': 'settings',
  '/connect': 'connect',
  '/find-people': 'find-people',
  // The Friends page is gone; old links land on Find people.
  '/friends': 'find-people',
  '/connections': 'connections',
  '/studio': 'studio',
  '/review': 'review',
  '/rooms': 'rooms',
  '/skills': 'skills',
  '/councils': 'councils',
  '/stacks': 'stacks',
  // Matched before /skills/<id>, so "new" can never be a skill's page.
  '/skills/new': 'skill-upload',
  '/suggestions': 'suggestions',
  '/academy': 'academy',
  '/enterprise': 'enterprise',
  '/admin/demo-requests': 'demo-requests',
  '/report-bug': 'bug-report',
  '/admin/bug-reports': 'bug-reports',
  '/report-content': 'content-report',
  '/admin/content-reports': 'content-reports',
  '/terms': 'terms',
  '/privacy': 'privacy',
}

export function matchRoute(pathname: string): Route {
  // Tolerate one trailing slash ("/me/"), but keep "/" itself.
  const path = /^\/.*[^/]\/$/.test(pathname)
    ? pathname.slice(0, -1)
    : pathname || '/'

  const name = STATIC[path]
  if (name) return { name, params: {} }

  const member = /^\/councils\/member\/(agent|skill)\/([^/]+)\/([^/]+)$/.exec(
    path,
  )
  if (member) {
    const id = agentIdSchema.safeParse(decodeSegment(member[2]))
    const version = versionSchema.safeParse(decodeSegment(member[3]))
    if (id.success && version.success)
      return {
        name: 'council-member',
        params: { kind: member[1], id: id.data, version: version.data },
      }
    return notFound()
  }
  const council = /^\/councils\/([^/]+)$/.exec(path)
  if (council) {
    const id = agentIdSchema.safeParse(decodeSegment(council[1]))
    if (id.success) return { name: 'council', params: { id: id.data } }
    return notFound()
  }

  const room = /^\/rooms\/([^/]+)$/.exec(path)
  if (room) {
    const id = decodeSegment(room[1])
    if (id !== null && id.length <= 64 && agentIdSchema.safeParse(id).success)
      return { name: 'room', params: { id } }
    return notFound()
  }

  const stack = /^\/stacks\/([^/]+)$/.exec(path)
  if (stack) {
    const id = decodeSegment(stack[1])
    if (id !== null && id.length <= 40 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id))
      return { name: 'stack-settings', params: { id } }
    return notFound()
  }

  const skill = /^\/skills\/([^/]+)$/.exec(path)
  if (skill) {
    const id = decodeSegment(skill[1])
    if (id !== null && agentIdSchema.safeParse(id).success)
      return { name: 'skill', params: { id } }
    return notFound()
  }

  // An agent's own address: the catalog with this agent's card open.
  const agent = /^\/agents\/([^/]+)$/.exec(path)
  if (agent) {
    const id = decodeSegment(agent[1])
    if (id !== null && agentIdSchema.safeParse(id).success)
      return { name: 'agents', params: { id } }
    return notFound()
  }

  const profile = /^\/u\/([^/]+)$/.exec(path)
  if (profile) {
    let handle: string
    try {
      handle = decodeURIComponent(profile[1])
    } catch {
      return notFound()
    }
    if (authorHandleSchema.safeParse(handle).success) {
      return { name: 'profile', params: { handle } }
    }
  }
  return notFound()
}

/**
 * The agent a location opens, or null. An agent's address is `/agents/<id>`;
 * `/agents?agent=<id>` is the older form and still opens it.
 */
export function agentIdAt(pathname: string, search: string): string | null {
  const route = matchRoute(pathname)
  if (route.name !== 'agents') return null
  return route.params.id ?? new URLSearchParams(search).get('agent')
}

/**
 * Where an old link should go, or null. `/?agent=<id>` and
 * `/agents?agent=<id>` become the agent's own address, `/agents/<id>`. Every
 * other query parameter and the hash are kept.
 */
export function legacyRedirect(
  pathname: string,
  search: string,
  hash = '',
): string | null {
  const route = matchRoute(pathname)
  if (route.name !== 'home' && route.name !== 'agents') return null
  if (route.params.id) return null
  const params = new URLSearchParams(search)
  const id = params.get('agent')
  if (!id) return null
  params.delete('agent')
  const rest = params.toString()
  return `/agents/${encodeURIComponent(id)}${rest ? `?${rest}` : ''}${hash}`
}

function decodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

function notFound(): Route {
  return { name: 'not-found', params: {} }
}

const SITE = 'AgentLemon'

/** The document title for a route. Home keeps the title from index.html. */
export function routeTitle(route: Route): string {
  switch (route.name) {
    case 'home':
      return `${SITE} · Achieve More.`
    case 'agents':
      return `Agents · ${SITE}`
    case 'search':
      return `Search · ${SITE}`
    case 'about':
      return `About AgentLemon · ${SITE}`
    case 'me':
      return `Profile · ${SITE}`
    case 'settings':
      return `Settings · ${SITE}`
    case 'connect':
      return `Connect to ${SITE}`
    case 'find-people':
      return `Find people · ${SITE}`
    case 'connections':
      return `Followers and following · ${SITE}`
    case 'studio':
      return `Manifest Studio · ${SITE}`
    case 'review':
      return `Review queue · ${SITE}`
    case 'rooms':
    case 'room':
      return `Rooms · ${SITE}`
    case 'profile':
      return `@${displayAuthorHandle(route.params.handle)} · ${SITE}`
    case 'councils':
      return 'Councils · ' + SITE
    case 'council':
    case 'council-member':
      return route.params.id + ' · Councils · ' + SITE
    case 'stacks':
      return `Stacks · ${SITE}`
    case 'stack-settings':
      return `${route.params.id} · Stacks · ${SITE}`
    case 'skills':
      return `Skills · ${SITE}`
    case 'skill-upload':
      return `Upload a skill · ${SITE}`
    case 'skill':
      return `${route.params.id} · Skills · ${SITE}`
    case 'demo-requests':
      return `Demo Requests · ${SITE}`
    case 'bug-report':
      return `Report a bug · ${SITE}`
    case 'bug-reports':
      return `Bug reports · ${SITE}`
    case 'content-report':
      return `Report content · ${SITE}`
    case 'content-reports':
      return `Content reports · ${SITE}`
    case 'terms':
      return `Terms of Service · ${SITE}`
    case 'privacy':
      return `Privacy Policy · ${SITE}`
    case 'enterprise':
      return `Enterprise Beta · ${SITE}`
    case 'suggestions':
      return `Suggestions · ${SITE}`
    case 'academy':
      return `What Is an AI Skill? AI Agent and Skills Registry · ${SITE}`
    case 'not-found':
      return `Page not found · ${SITE}`
  }
}
