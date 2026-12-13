import { lintManifest, lintSkill, type LintFinding } from './safetyLinter'
import { lintCouncil } from '../services/councilSafety'
import type { AgentManifest } from '../types/agent'
import type { CouncilManifest } from '../types/council'
import type { SkillManifest } from '../types/skill'

/** Findings about private data or credentials, which the publisher confirms. */
const PRIVATE_DATA_RULES = new Set(['SL-05', 'SL-06', 'SL-13', 'SL-15'])

export interface PublishNotes {
  /** A real key in the text: sharing is refused until it is removed. */
  blocks: LintFinding[]
  /** Might be private data: the publisher reads and confirms. */
  warnings: LintFinding[]
}

function lintAny(item: object): LintFinding[] {
  if ('prompt_blueprint' in item)
    return lintManifest(item as AgentManifest).findings
  if ('members' in item) return lintCouncil(item as CouncilManifest).findings
  if ('files' in item) return lintSkill(item as SkillManifest).findings
  return []
}

export function publishNotes(item: object): PublishNotes {
  const findings = lintAny(item)
  return {
    blocks: findings.filter((f) => f.severity === 'block'),
    warnings: findings.filter(
      (f) => f.severity === 'warn' && PRIVATE_DATA_RULES.has(f.rule),
    ),
  }
}
