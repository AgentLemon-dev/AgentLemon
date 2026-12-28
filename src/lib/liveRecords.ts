/**
 * Turns the Firestore documents the live query returns into the entries the
 * pages show. It applies the same checks the hourly export applies before it
 * publishes an item: the stored record must be valid, its id and author must
 * match, and the safety linter must have no blocking finding. A document that
 * fails any of them is left out, so the live layer never shows more than the
 * next rebuild would. Loaded only with the live query (it pulls in the
 * schemas and the linter).
 */
import type { AgentManifest } from '../types/agent'
import type { SkillManifest } from '../types/skill'
import { manifestSchema } from './manifestSchema'
import { lintManifest, lintSkill } from './safetyLinter'
import { validateSkillRecord } from './skillSchema'
import { validateAgentRecord } from './validateManifest'

export interface LiveDoc {
  id: string
  data: unknown
}

export function liveSkillManifests(docs: readonly LiveDoc[]): SkillManifest[] {
  const out: SkillManifest[] = []
  for (const { id, data } of docs) {
    const parsed = validateSkillRecord(data)
    if (!parsed.ok) continue
    const { owner_uid, review_status, ...manifest } = parsed.value
    delete manifest.saved_from_chat
    if (
      review_status !== 'approved' ||
      manifest.visibility !== 'public' ||
      manifest.author.uid !== owner_uid ||
      manifest.id !== id
    )
      continue
    if (lintSkill(manifest).findings.some((f) => f.severity === 'block'))
      continue
    out.push(manifest)
  }
  return out
}

export function liveAgentManifests(docs: readonly LiveDoc[]): AgentManifest[] {
  const out: AgentManifest[] = []
  for (const { id, data } of docs) {
    let record
    try {
      record = validateAgentRecord(data)
    } catch {
      continue
    }
    if (
      record.review_status !== 'approved' ||
      record.visibility !== 'public' ||
      record.id !== id
    )
      continue
    const manifest = manifestSchema.strip().parse(record) as AgentManifest
    if (lintManifest(manifest).findings.some((f) => f.severity === 'block'))
      continue
    out.push(manifest)
  }
  return out
}
