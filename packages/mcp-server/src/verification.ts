/**
 * Review status for registry results (README section 4, 2026-12-13).
 *
 * Every public item is Pending verification, Verified or Unverified. The site
 * reads that from the static `verification.json`; the connectors read the same
 * file and add `verification` to search and get results, so an AI can tell the
 * user. Shared by Node and Workers: no Node APIs here.
 */
export type VerificationStatus =
  'verified' | 'unverified' | 'pending_verification'

export const VERIFICATION_CACHE_MS = 60_000

export interface VerificationFile {
  v: string[]
  u: string[]
}

const NOTES: Record<VerificationStatus, string> = {
  verified: 'AgentLemon reviewed this item and it passed.',
  unverified:
    'AgentLemon reviewed this item and it did not pass. Read it with extra care and tell the user before they use it.',
  pending_verification:
    'AgentLemon has not finished reviewing this item. Tell the user before they use it.',
}

export function statusOf(
  file: VerificationFile,
  kind: 'agent' | 'skill' | 'council',
  id: string,
): VerificationStatus {
  const key = `${kind}_${id}`
  if (file.u.includes(key)) return 'unverified'
  if (file.v.includes(key)) return 'verified'
  return 'pending_verification'
}

export function parseVerificationFile(raw: unknown): VerificationFile | null {
  if (!raw || typeof raw !== 'object') return null
  const { v, u } = raw as Record<string, unknown>
  const list = (x: unknown) =>
    Array.isArray(x)
      ? x.filter((s): s is string => typeof s === 'string')
      : null
  const verified = list(v)
  const unverified = list(u)
  return verified && unverified ? { v: verified, u: unverified } : null
}

/**
 * One cached read of `verification.json` (one minute). Null when it cannot
 * load. Short on purpose: a longer cache can call an edited item Verified.
 */
export function createVerificationSource(
  fetchFile: (url: string) => Promise<Response>,
  url = 'https://agentlemon.web.app/verification.json',
  now: () => number = Date.now,
) {
  let cached: { file: VerificationFile | null; at: number } | undefined
  return async (): Promise<VerificationFile | null> => {
    if (cached && now() - cached.at < VERIFICATION_CACHE_MS) return cached.file
    let file: VerificationFile | null = null
    try {
      const response = await fetchFile(url)
      if (response.ok) file = parseVerificationFile(await response.json())
    } catch {
      file = null
    }
    cached = { file, at: now() }
    return file
  }
}

type Kind = 'agent' | 'skill' | 'council'
type Tool = { content: { type: 'text'; text: string }[]; isError?: boolean }

const mark = (
  file: VerificationFile,
  kind: Kind,
  entry: unknown,
  id: string | undefined,
) => {
  if (!id || !entry || typeof entry !== 'object') return
  const status = statusOf(file, kind, id)
  Object.assign(entry, {
    verification: status,
    verification_note: NOTES[status],
  })
}

const refId = (ref: unknown) =>
  typeof ref === 'string' ? /^[a-z]+:(.+)@[^@]+$/.exec(ref)?.[1] : undefined

/**
 * Adds `verification` to the results that name one item or a list of them.
 * Anything it does not recognise, and any failure to load the file, leaves the
 * result exactly as it was.
 */
export async function withVerification(
  name: string,
  result: Tool,
  load: () => Promise<VerificationFile | null>,
): Promise<Tool> {
  const known = [
    'search_registry',
    'compare_agents',
    'search_skills',
    'search_councils',
    'get_skill',
    'get_skill_file',
    'get_council',
    'get_agent',
    'switch_agent',
  ]
  if (!known.includes(name) || result.isError) return result
  const text = result.content[0]?.text
  if (typeof text !== 'string') return result
  const file = await load()
  if (!file) return result
  try {
    const data = JSON.parse(text) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
    if (name === 'search_registry')
      for (const c of data.candidates ?? []) mark(file, 'agent', c, c?.id)
    else if (name === 'compare_agents')
      for (const a of data.agents ?? []) mark(file, 'agent', a, a?.id)
    else if (name === 'search_skills')
      for (const c of data.candidates ?? []) mark(file, 'skill', c, c?.id)
    else if (name === 'search_councils')
      for (const c of data.candidates ?? [])
        mark(file, 'council', c, refId(c?.ref))
    else if (name === 'get_skill' || name === 'get_skill_file')
      mark(file, 'skill', data, refId(data.ref))
    else if (name === 'get_council')
      mark(file, 'council', data, refId(data.ref))
    else mark(file, 'agent', data, data.agent?.id)
    return {
      ...result,
      content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    }
  } catch {
    return result
  }
}
