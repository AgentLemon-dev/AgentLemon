/**
 * Web addresses (ids) that belong to AgentLemon's built-in samples (README
 * section 4, 2026-12-17). Samples live in the static catalog, not in the
 * database, so the database's "id is taken" check never saw them, and a user
 * item with a sample's id went public but was dropped from the catalog. Every
 * public item must have its own id (Aidan, 2026-12-17), so these are refused
 * at save and at publish. tests/reserved-ids.test.ts keeps the lists in step
 * with src/data.
 */
export const RESERVED_AGENT_IDS: readonly string[] = [
  'academic-paper-synthesizer',
  'assignment-rubric-reviewer',
  'bug-reproduction-coach',
  'campaign-brief-crew',
  'career-transition-mapper',
  'churn-risk-forecaster',
  'code-change-review-coach',
  'contract-plain-language-reviewer',
  'corpus-evidence-reviewer',
  'course-project-planner',
  'customer-case-resolution-coach',
  'debt-payoff-strategy-coach',
  'decision-evidence-mapper',
  'exam-prep-coach',
  'executive-strategy-memo',
  'fastapi-mcp-scaffolder',
  'financial-model-reviewer',
  'freelance-scope-and-quote-planner',
  'household-money-review-coach',
  'incident-hypothesis-review',
  'interview-theme-synthesizer',
  'job-offer-compensation-coach',
  'k8s-manifest-hardening',
  'money-goals-planner',
  'networking-outreach-coach',
  'podcast-episode-producer',
  'portfolio-rebalancing-coach',
  'postgres-index-tuner',
  'presentation-coach',
  'python-regex-deobfuscator',
  'react19-tailwind-modernizer',
  'release-readiness-coach',
  'research-claim-auditor',
  'research-scope-interviewer',
  'scholarship-application-planner',
  'sec-10k-auditor',
  'solidity-reentrancy-guard',
  'spreadsheet-automation-builder',
  'story-continuity-editor',
  'thirteen-week-cash-flow-planner',
  'valuation-analyst',
  'vendor-quote-decision-coach',
  'weekly-business-review-facilitator',
  'workflow-handoff-designer',
]

export const RESERVED_SKILL_IDS: readonly string[] = [
  'binomial-option-pricing',
  'black-scholes-option-pricing',
  'bond-pricing-duration-convexity',
  'break-even-analysis',
  'capital-budgeting-npv-irr',
  'capm-beta-regression',
  'cheat-sheet-builder',
  'comparable-companies-analysis',
  'concept-explainer',
  'cover-letter-drafter',
  'dcf-valuation-model',
  'earnings-report-summary',
  'economic-calendar-brief',
  'email-reply-drafter',
  'email-to-action-items',
  'fed-decision-explainer',
  'flashcard-maker',
  'interview-prep-questions',
  'job-posting-analyzer',
  'lbo-model',
  'lecture-notes-cleanup',
  'loan-amortization-schedule',
  'market-close-brief',
  'market-open-brief',
  'meeting-notes-cleanup',
  'mistake-log-review',
  'monte-carlo-simulation',
  'morning-news-brief',
  'portfolio-optimization-efficient-frontier',
  'practice-exam-simulator',
  'practice-quiz-maker',
  'research-source-check',
  'resume-bullet-rewriter',
  'sensitivity-and-scenario-tables',
  'spaced-review-planner',
  'stock-snapshot',
  'study-packet-builder',
  'three-statement-model',
  'value-at-risk',
  'wacc-calculator',
  'weak-spot-finder',
  'weekly-plan',
]

export const RESERVED_COUNCIL_IDS: readonly string[] = [
  'bug-fix-council',
  'career-pivot-council',
  'exam-prep-council',
  'financial-model-council',
  'household-money-review-council',
  'investment-memo-council',
  'job-application-council',
  'podcast-episode-council',
  'research-brief-council',
  'small-business-cash-review-council',
  'student-capstone-council',
]

const sets = {
  agent: new Set(RESERVED_AGENT_IDS),
  skill: new Set(RESERVED_SKILL_IDS),
  council: new Set(RESERVED_COUNCIL_IDS),
}

export function isReservedId(
  kind: 'agent' | 'skill' | 'council',
  id: string,
): boolean {
  return sets[kind].has(id)
}

export function reservedIdMessage(
  kind: 'agent' | 'skill' | 'council',
  id: string,
  suggestion?: string,
) {
  const example = suggestion
    ? `"${suggestion}"`
    : `"${id}-2" or one with your name in it`
  return `"${id}" is the web address of an AgentLemon sample ${kind}. Every public item needs its own address, so choose a different id (for example ${example}). The display name can stay the same.`
}

/** The id plus the owner's handle: the first alternative the site suggests. */
export function idWithHandle(id: string, handle: string | undefined): string {
  const tail = (handle ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const clean = tail.replace(/^-+|-+$/g, '')
  return clean ? `${id}-${clean}` : `${id}-2`
}

/** A random suffix for a hidden private address: 4 lowercase letters/digits. */
export function hiddenSuffix(random: () => number = Math.random): string {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789'
  let out = ''
  for (let i = 0; i < 4; i++) out += chars[Math.floor(random() * chars.length)]
  return out
}

/**
 * A private item's hidden address: the id plus 4 random characters, at most
 * 64 long. Private items claim a real address only when shared (Aidan,
 * 2026-12-17), so a taken id never blocks a private save.
 */
export function hiddenId(id: string, random: () => number = Math.random) {
  const base = id.slice(0, 59).replace(/-+$/, '')
  return `${base}-${hiddenSuffix(random)}`
}
