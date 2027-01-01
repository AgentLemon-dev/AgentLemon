/**
 * AgentLemon stacks contract (ST-1). Specification: docs/STACKS.md.
 *
 * The connector calls each AI's coverage list a stack. The owner-only
 * `users/{uid}/private/stacks` document stores those AIs, routing rules and
 * placements. The site's named work stacks live in `work_categories`.
 *
 * Nothing here is public. The app list is wider than `OriginApp` on purpose
 * and never leaves stacks data: released local servers parse `origins.json`
 * strictly, so the public union stays as it is.
 */

export const STACKS_SCHEMA_VERSION = 1

/** Wider than OriginApp on purpose. Lives only in stacks data. */
export type StackApp =
  'claude' | 'chatgpt' | 'gemini' | 'cursor' | 'codex' | 'copilot' | 'other'

export type StackColor = 'teal' | 'orange' | 'pink' | 'green' | 'purple' | 'ink'

export type StackCapability =
  'browse' | 'code' | 'files' | 'images' | 'artifacts'

export interface Stack {
  /** Slug, unique within the doc. */
  id: string
  /** 1 to 40 characters. */
  name: string
  app: StackApp
  color: StackColor
  capabilities: StackCapability[]
  /** ISO 8601. Set by the connector's get_my_stack, at most every 10 minutes. */
  last_read_at?: string
}

export type ItemKind = 'agent' | 'skill' | 'council'

/** kind:id with no version: a stack follows the user's latest version. */
export type ItemKey = `${ItemKind}:${string}`

export interface Placement {
  /** Stack ids. An empty array means Unsorted. */
  stacks: string[]
  placed_by: 'rule' | 'user'
  /** Councils only. Member ref (kind:id, no version) -> stack id. */
  members?: Record<string, string>
  /** ISO 8601. */
  updated_at: string
}

export type RuleWhen =
  | { saved_from: StackApp }
  | { tag: string }
  | { kind: ItemKind }
  | { needs: StackCapability }

export interface StackRule {
  id: string
  when: RuleWhen
  /** Stack id. */
  to: string
}

export interface StacksDoc {
  stacks_schema_version: typeof STACKS_SCHEMA_VERSION
  /** Array order is display order. */
  stacks: Stack[]
  /** First match wins. Unsorted is the implicit last rule. */
  rules: StackRule[]
  placements: Record<ItemKey, Placement>
  /** ISO 8601. */
  updated_at: string
}

export type ActivityType =
  'load' | 'read' | 'save' | 'move' | 'split' | 'handoff' | 'warn'

export interface ActivityEvent {
  /** ISO 8601. */
  at: string
  type: ActivityType
  /** Stack id, when the event belongs to one stack. */
  stack?: string
  item?: ItemKey
  /** Short plain text, at most 200 characters. */
  detail?: string
}

/** `users/{uid}/private/stack_activity`: the newest 300 events, oldest first. */
export interface StackActivityDoc {
  stacks_schema_version: typeof STACKS_SCHEMA_VERSION
  events: ActivityEvent[]
  /** ISO 8601. */
  updated_at: string
}
