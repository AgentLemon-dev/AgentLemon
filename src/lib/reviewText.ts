// What a reviewer reads, and the fingerprint of it. Pure: no Node or browser
// APIs, so the review job, the catalog export and the site share one definition
// of "this exact content". The Verified badge is tied to this fingerprint.
import type { AgentManifest } from '../types/agent'
import type { SkillManifest } from '../types/skill'
import type { CouncilManifest } from '../types/council'

export type ReviewKind = 'agent' | 'skill' | 'council'
export type ReviewRecord = AgentManifest | SkillManifest | CouncilManifest

/**
 * Object keys in one fixed order. Firestore returns map keys sorted, while the
 * catalog export puts them back in schema order, so without this the same
 * item would read as two different texts and never stay Verified.
 */
const sortKeys = (_key: string, value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      )
    : value

/** Everything a reviewer reads, in a fixed order. Every skill file is included. */
export function reviewText(kind: ReviewKind, record: ReviewRecord): string {
  const parts: string[] = []
  const add = (label: string, value: unknown) => {
    if (value === undefined || value === null || value === '') return
    parts.push(
      `## ${label}\n${typeof value === 'string' ? value : JSON.stringify(value, sortKeys, 1)}`,
    )
  }
  add('name', record.name)
  add('description', record.description)
  add('tags', record.tags)
  if (kind === 'agent') {
    const agent = record as AgentManifest
    add('system_prompt', agent.prompt_blueprint?.system_prompt)
    add('instructions', agent.prompt_blueprint?.instructions)
    add('verification_rules', agent.prompt_blueprint?.verification_rules)
    add('tools_required', agent.tools_required)
    add('input_schema', agent.input_schema)
    add('output_schema', agent.output_schema)
  } else if (kind === 'skill') {
    for (const file of (record as SkillManifest).files ?? [])
      add(`file ${file.path}`, file.content)
  } else {
    const council = record as CouncilManifest
    add('instructions', council.instructions)
    add(
      'members',
      council.members?.map((m) => `${m.ref.kind} ${m.ref.id}: ${m.role}`),
    )
  }
  return parts.join('\n\n')
}
