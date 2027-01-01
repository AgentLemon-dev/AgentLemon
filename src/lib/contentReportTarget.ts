import { agentIdSchema } from './manifestSchema'
import { matchRoute } from '../router/routes'
import type { ReportKind } from '../services/ratings'

const SITE = 'https://agentlemon.dev'
const HOSTS = new Set(['agentlemon.dev', 'agentlemon.web.app'])
export const CONTENT_REPORT_QUERY = 'content-report'

type Target =
  | { kind: 'profile'; id: string; path: string }
  | { kind: ReportKind; id: string; path: string }

/** Recognize a whole address and build a new internal path from validated parts. */
export function contentReportTarget(location: string): Target | null {
  const text = location.trim()
  // Existing Report links on profiles add this exact suffix.
  const profileNote = text.endsWith(' (profile)')
  const address = profileNote ? text.slice(0, -' (profile)'.length) : text
  if (
    /[\s\\\p{Cc}]/u.test(address) ||
    !/^(?:\/(?!\/)|https?:\/\/)/i.test(address)
  )
    return null
  let url: URL
  try {
    url = new URL(address, SITE)
  } catch {
    return null
  }
  if (!HOSTS.has(url.hostname) || url.port || url.username || url.password)
    return null

  const route = matchRoute(url.pathname)
  const { handle, id } = route.params
  if (route.name === 'profile')
    return { kind: 'profile', id: handle, path: `/u/${handle}` }
  if (profileNote) return null
  if (route.name === 'skill')
    return { kind: 'skill', id, path: `/skills/${id}` }
  if (route.name === 'council')
    return { kind: 'council', id, path: `/councils/${id}` }
  if (route.name === 'agents' || route.name === 'home') {
    const agent = agentIdSchema.safeParse(id ?? url.searchParams.get('agent'))
    if (agent.success)
      return { kind: 'agent', id: agent.data, path: `/agents/${agent.data}` }
  }
  return null
}
