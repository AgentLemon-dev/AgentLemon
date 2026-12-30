// Writes search names for public items that passed review (README section 4,
// 2026-12-22). Runs at the end of the scheduled safety review, so a new upload
// is named in the run that verifies it, and older items are named a few at a
// time (MAX_PER_RUN) until every public skill and agent has one. The name is
// used only in the hidden title and description of the item's own page. It reads
// only what the public site already shows, and writes only the closed
// documents moderation_state/seo_skill and moderation_state/seo_agent, so no
// stored item gains a field and no security rule changes.
import type { Firestore } from 'firebase-admin/firestore'
import {
  emptySeoNames,
  namingInput,
  namingMessages,
  parseNaming,
  readSeoNames,
  SEO_KINDS,
  seoKey,
} from '../src/lib/seoNames'
import type { SeoKind, SeoName, SeoNames } from '../src/lib/seoNames'
import type { AiResult } from './groqClient'

/** Small batches keep the free Groq quota for the safety review itself. */
export const MAX_PER_RUN = 6
/** An item the model cannot name this many times in a row is left alone. */
export const MAX_FAILURES = 3
/** Firestore holds about 1 MiB per document; stop well before it. */
const MAX_DOC_BYTES = 800_000

export interface NamingCandidate {
  kind: SeoKind
  id: string
  name: string
  description: string
  tags: string[]
  /** The item's own instructions, clipped by namingInput. */
  body: string
  /** The maintainers' samples are named after user items. */
  sample: boolean
}

export interface SeoStore {
  read(): Promise<{ names: SeoNames; failures: Record<string, number> }>
  write(
    kind: SeoKind,
    id: string,
    name: SeoName | null,
    failures: number,
  ): Promise<void>
}

export type Needed = (kind: SeoKind, id: string) => boolean

export interface NamingDeps {
  store: SeoStore
  /**
   * Public items that passed review and that `needed` accepts, from the public
   * site. Only their files are downloaded, and nothing more when there are none.
   */
  candidates(needed: Needed): Promise<NamingCandidate[]>
  ask(messages: { role: string; content: string }[]): Promise<AiResult>
  log(line: string): void
}

export interface NamingSummary {
  named: number
  failed: number
  waiting: number
}

export async function nameMissing(
  deps: NamingDeps,
  max = MAX_PER_RUN,
): Promise<NamingSummary> {
  const summary: NamingSummary = { named: 0, failed: 0, waiting: 0 }
  const { names, failures } = await deps.store.read()
  const needed: Needed = (kind, id) =>
    !names[kind][id] && (failures[seoKey(kind, id)] ?? 0) < MAX_FAILURES
  const todo = (await deps.candidates(needed))
    .filter((c) => needed(c.kind, c.id))
    // People's own uploads first, then the samples.
    .sort((a, b) => Number(a.sample) - Number(b.sample))
  for (const [index, c] of todo.entries()) {
    if (summary.named + summary.failed >= max) {
      summary.waiting = todo.length - index
      break
    }
    const reply = await deps.ask(namingMessages(c.kind, namingInput(c)))
    if (!reply.ok) {
      deps.log(`Naming stopped: ${reply.reason}`)
      summary.waiting = todo.length - index
      break
    }
    const parsed = parseNaming(reply.content)
    const key = seoKey(c.kind, c.id)
    if (!parsed) {
      const count = (failures[key] ?? 0) + 1
      failures[key] = count
      await deps.store.write(c.kind, c.id, null, count)
      summary.failed += 1
      deps.log(`Could not name ${key} (attempt ${count})`)
      continue
    }
    await deps.store.write(c.kind, c.id, parsed, 0)
    names[c.kind][c.id] = parsed
    summary.named += 1
    deps.log(`Named ${key}`)
  }
  return summary
}

// ---------------------------------------------------------------------------
// Firestore side. The documents are closed to browsers (no security rule), so
// only the scheduled jobs, which hold the service account, can read or write.

const docFor = (kind: SeoKind) => `moderation_state/seo_${kind}`

export async function readStoredSeoNames(
  db: Firestore,
): Promise<{ names: SeoNames; failures: Record<string, number> }> {
  const names = emptySeoNames()
  const failures: Record<string, number> = {}
  for (const kind of SEO_KINDS) {
    const data = (await db.doc(docFor(kind)).get()).data() ?? {}
    names[kind] = readSeoNames({ [kind]: data.items })[kind]
    const raw = data.failures
    if (raw && typeof raw === 'object')
      for (const [id, count] of Object.entries(raw))
        if (typeof count === 'number') failures[seoKey(kind, id)] = count
  }
  return { names, failures }
}

export function firestoreSeoStore(db: Firestore): SeoStore {
  return {
    read: () => readStoredSeoNames(db),
    async write(kind, id, name, failures) {
      const ref = db.doc(docFor(kind))
      const current = (await ref.get()).data() ?? {}
      if (JSON.stringify(current).length > MAX_DOC_BYTES)
        throw new Error(`${docFor(kind)} is nearly full; shard it`)
      await ref.set(
        {
          ...(name ? { items: { [id]: name } } : {}),
          failures: { [id]: failures },
        },
        { merge: true },
      )
    },
  }
}

// ---------------------------------------------------------------------------
// Public side: the same files the site serves, so seeds and user items are
// treated alike and only items shown as Verified are named.

interface PublicAgent {
  id: string
  name: string
  description: string
  tags?: string[]
  author?: { uid?: string }
  prompt_blueprint?: { instructions?: string[]; verification_rules?: string[] }
}
interface PublicSkillEntry {
  id: string
  version: string
  name: string
  description: string
  tags?: string[]
  author?: { uid?: string }
}

/**
 * The maintainers' starter items. Before the move to the official account their
 * owner is the name 'agentforge'; after it the username 'agentlemon' is the
 * official account's alone, so either marks a starter item.
 */
function isSample(author?: { uid?: string; handle?: string }) {
  return author?.uid === 'agentforge' || author?.handle === 'agentlemon'
}

export async function fetchCandidates(
  origin: string,
  fetchImpl: typeof fetch = fetch,
  log: (line: string) => void = () => {},
  needed: Needed = () => true,
): Promise<NamingCandidate[]> {
  const get = async (path: string): Promise<unknown> => {
    const response = await fetchImpl(`${origin}${path}`)
    if (!response.ok)
      throw new Error(`${path} returned HTTP ${response.status}`)
    return response.json()
  }
  const verified = new Set(
    (((await get('/verification.json')) as { v?: string[] }).v ?? []).filter(
      (key) =>
        SEO_KINDS.some(
          (kind) =>
            key.startsWith(seoKey(kind, '')) &&
            needed(kind, key.slice(seoKey(kind, '').length)),
        ),
    ),
  )
  // The usual case: every Verified item has its name. One small file was read.
  if (verified.size === 0) return []
  const out: NamingCandidate[] = []
  const agents = (await get('/catalog.json')) as PublicAgent[]
  for (const agent of Array.isArray(agents) ? agents : []) {
    if (!verified.has(seoKey('agent', agent.id))) continue
    out.push({
      kind: 'agent',
      id: agent.id,
      name: agent.name,
      description: agent.description,
      tags: agent.tags ?? [],
      body: (agent.prompt_blueprint?.instructions ?? []).join('\n'),
      sample: isSample(agent.author),
    })
  }
  const skills = (await get('/skills.json')) as { skills?: PublicSkillEntry[] }
  for (const skill of skills.skills ?? []) {
    if (!verified.has(seoKey('skill', skill.id))) continue
    let body = ''
    try {
      const file = (await get(
        `/skills/${encodeURIComponent(skill.id)}/${encodeURIComponent(skill.version)}.json`,
      )) as { files?: { path: string; content: string }[] }
      body =
        file.files
          ?.find((f) => f.path === 'SKILL.md')
          ?.content.replace(/^---[\s\S]*?---\s*/, '') ?? ''
    } catch (error) {
      // The item is still named from its description.
      log(
        `No file for skill_${skill.id}: ${error instanceof Error ? error.message : 'unknown'}`,
      )
    }
    out.push({
      kind: 'skill',
      id: skill.id,
      name: skill.name,
      description: skill.description,
      tags: skill.tags ?? [],
      body,
      sample: isSample(skill.author),
    })
  }
  return out
}
