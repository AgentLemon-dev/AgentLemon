/**
 * Stacks (ST-1): which AI covers which of the user's items.
 * Specification: docs/STACKS.md. Types: src/types/stack.ts.
 *
 * Pure functions only. The remote connector's Worker imports this module, so
 * it must stay free of Node APIs, Ajv, and eval (like portability.ts). Every
 * operation returns a new document and never mutates its input.
 */
import { z } from 'zod'
import { detectAppTools } from './portability'
import {
  STACKS_SCHEMA_VERSION,
  type ActivityEvent,
  type ActivityType,
  type ItemKey,
  type ItemKind,
  type Placement,
  type RuleWhen,
  type Stack,
  type StackActivityDoc,
  type StackApp,
  type StackCapability,
  type StackColor,
  type StackRule,
  type StacksDoc,
} from '../types/stack'

/* ---------- Limits and constants ---------- */

export const MAX_STACKS = 12
export const MAX_RULES = 40
export const MAX_PLACEMENTS = 600
export const MAX_COUNCIL_MEMBERS = 20
/** Events a reader shows and a full rewrite keeps. */
export const MAX_ACTIVITY = 300
/**
 * Events the stored log may hold. The connector appends with a server-side
 * transform (no read), so the log can grow past 300 until the next full
 * rewrite trims it; the rules stop it at 400.
 */
export const MAX_ACTIVITY_STORED = 400
export const STACK_NAME_MAX = 40
export const ACTIVITY_DETAIL_MAX = 200
/** get_my_stack writes last_read_at at most this often. */
export const READ_THROTTLE_MS = 10 * 60 * 1000

export const STACK_APPS: readonly StackApp[] = [
  'claude',
  'chatgpt',
  'gemini',
  'cursor',
  'codex',
  'copilot',
  'other',
]
export const STACK_COLORS: readonly StackColor[] = [
  'teal',
  'orange',
  'pink',
  'green',
  'purple',
  'ink',
]
export const STACK_CAPABILITIES: readonly StackCapability[] = [
  'browse',
  'code',
  'files',
  'images',
  'artifacts',
]
export const ACTIVITY_TYPES: readonly ActivityType[] = [
  'load',
  'read',
  'save',
  'move',
  'split',
  'handoff',
  'warn',
]

export const APP_LABELS: Record<StackApp, string> = {
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
  cursor: 'Cursor',
  codex: 'Codex',
  copilot: 'Copilot',
  other: 'Another AI',
}

export const CAPABILITY_LABELS: Record<StackCapability, string> = {
  browse: 'browse the web',
  code: 'run code',
  files: 'read files',
  images: 'read images',
  artifacts: 'make artifacts',
}

/**
 * Apps whose connector grant carries a host we can name. Only claude.ai and
 * chatgpt.com are confirmed from real grant records (packages/connector/src/
 * oauth.ts pins exactly those two). Every other app's stack is filled by hand.
 */
export const DETECTABLE_APPS: readonly StackApp[] = ['claude', 'chatgpt']

/** Starting values for a new stack. The user edits them in stack settings. */
export const APP_DEFAULTS: Record<
  StackApp,
  { color: StackColor; capabilities: StackCapability[] }
> = {
  claude: {
    color: 'orange',
    capabilities: ['browse', 'code', 'files', 'images', 'artifacts'],
  },
  chatgpt: {
    color: 'teal',
    capabilities: ['browse', 'code', 'files', 'images'],
  },
  gemini: { color: 'pink', capabilities: ['browse', 'files', 'images'] },
  cursor: { color: 'ink', capabilities: ['code', 'files'] },
  codex: { color: 'green', capabilities: ['code', 'files'] },
  copilot: { color: 'purple', capabilities: ['code', 'files'] },
  other: { color: 'ink', capabilities: [] },
}

/**
 * What an app-specific tool named in an item (portability.ts) needs from the
 * AI that runs it. Tools that need nothing a stack can lack are left out.
 */
export const TOOL_CAPABILITIES: Record<string, StackCapability[]> = {
  'Claude in Chrome': ['browse'],
  'Deep Research': ['browse'],
  'Computer Use': ['browse'],
  'Claude Code': ['code', 'files'],
  'Code Interpreter': ['code', 'files'],
  'ChatGPT Data Analysis': ['code', 'files'],
  Artifacts: ['artifacts'],
  'ChatGPT Canvas': ['artifacts'],
}

/* ---------- Small helpers ---------- */

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function itemKey(kind: ItemKind, id: string): ItemKey {
  return `${kind}:${id}`
}

export function parseItemKey(
  key: string,
): { kind: ItemKind; id: string } | null {
  const match = /^(agent|skill|council):([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(key)
  return match ? { kind: match[1] as ItemKind, id: match[2] } : null
}

export function appLabel(app: StackApp): string {
  return APP_LABELS[app]
}

/** Two letters for the stack tile: "Claude" -> "Cl", "ChatGPT" -> "Ch". */
export function monogram(name: string): string {
  const letters = name.replace(/[^\p{L}\p{N}]/gu, '')
  if (!letters) return '?'
  return letters[0].toUpperCase() + (letters[1] ?? '').toLowerCase()
}

export function isDetectable(app: StackApp): boolean {
  return DETECTABLE_APPS.includes(app)
}

/** A slug for a new stack, unique within the doc. */
export function newStackId(doc: StacksDoc | null, name: string): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32)
      .replace(/-+$/, '') || 'stack'
  const taken = new Set(doc?.stacks.map(({ id }) => id))
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`
}

function newRuleId(doc: StacksDoc): string {
  const taken = new Set(doc.rules.map(({ id }) => id))
  for (let n = 1; ; n++) if (!taken.has(`r${n}`)) return `r${n}`
}

function iso(now: number | Date | string): string {
  return typeof now === 'string' ? now : new Date(now).toISOString()
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)]
}

/** The placement for an item, or undefined when none is stored. */
export function placementOf(
  doc: StacksDoc,
  key: ItemKey,
): Placement | undefined {
  return Object.prototype.hasOwnProperty.call(doc.placements, key)
    ? doc.placements[key]
    : undefined
}

export function stackById(doc: StacksDoc, id: string): Stack | undefined {
  return doc.stacks.find((stack) => stack.id === id)
}

/**
 * What the page calls items no stack covers. Stored data keeps calling them
 * "unsorted" (an empty `stacks` array, and the id 'unsorted' in the page);
 * only this label changed.
 */
export const BENCH_LABEL = 'No AI yet'

export function stackName(doc: StacksDoc, id: string | null | undefined) {
  return (id && stackById(doc, id)?.name) || BENCH_LABEL
}

/** Stack ids in display order, dropping ids that no longer exist. */
function ordered(doc: StacksDoc, ids: readonly string[]): string[] {
  const wanted = new Set(ids)
  return doc.stacks.filter(({ id }) => wanted.has(id)).map(({ id }) => id)
}

/* ---------- Validation ---------- */

const isoString = z
  .string()
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Expected a date')
const stackIdSchema = z.string().max(40).regex(slug)
const keySchema = z
  .string()
  .max(1600)
  .regex(/^(agent|skill|council):[a-z0-9]+(?:-[a-z0-9]+)*$/)
const memberKeySchema = z
  .string()
  .max(1600)
  .regex(/^(agent|skill):[a-z0-9]+(?:-[a-z0-9]+)*$/)
const tagSchema = z
  .string()
  .min(1)
  .max(50)
  .regex(/^[a-z0-9][a-z0-9 .+#_-]*$/)

export const stackSchema = z.strictObject({
  id: stackIdSchema,
  name: z.string().trim().min(1).max(STACK_NAME_MAX),
  app: z.enum(STACK_APPS as [StackApp, ...StackApp[]]),
  color: z.enum(STACK_COLORS as [StackColor, ...StackColor[]]),
  capabilities: z
    .array(
      z.enum(STACK_CAPABILITIES as [StackCapability, ...StackCapability[]]),
    )
    .max(STACK_CAPABILITIES.length)
    .refine((list) => new Set(list).size === list.length, 'Repeated value'),
  last_read_at: isoString.optional(),
})

const capabilityEnum = z.enum(
  STACK_CAPABILITIES as [StackCapability, ...StackCapability[]],
)
export const ruleWhenSchema = z.union([
  z.strictObject({
    saved_from: z.enum(STACK_APPS as [StackApp, ...StackApp[]]),
  }),
  z.strictObject({ tag: tagSchema }),
  z.strictObject({ kind: z.enum(['agent', 'skill', 'council']) }),
  z.strictObject({ needs: capabilityEnum }),
])

const ruleSchema = z.strictObject({
  id: z
    .string()
    .min(1)
    .max(40)
    .regex(/^[a-z0-9-]+$/),
  when: ruleWhenSchema,
  to: stackIdSchema,
})

const placementSchema = z.strictObject({
  stacks: z.array(stackIdSchema).max(MAX_STACKS),
  placed_by: z.enum(['rule', 'user']),
  members: z.record(memberKeySchema, stackIdSchema).optional(),
  updated_at: isoString,
})

export const stacksDocSchema = z
  .strictObject({
    stacks_schema_version: z.literal(STACKS_SCHEMA_VERSION),
    stacks: z.array(stackSchema).max(MAX_STACKS),
    rules: z.array(ruleSchema).max(MAX_RULES),
    placements: z.record(keySchema, placementSchema),
    updated_at: isoString,
  })
  .superRefine((doc, ctx) => {
    const ids = new Set<string>()
    for (const [index, stack] of doc.stacks.entries()) {
      if (ids.has(stack.id))
        ctx.addIssue({
          code: 'custom',
          path: ['stacks', index, 'id'],
          message: 'Stack ids must be unique',
        })
      ids.add(stack.id)
    }
    const ruleIds = new Set<string>()
    for (const [index, rule] of doc.rules.entries()) {
      if (!ids.has(rule.to))
        ctx.addIssue({
          code: 'custom',
          path: ['rules', index, 'to'],
          message: 'The rule points at a stack that does not exist',
        })
      if (ruleIds.has(rule.id))
        ctx.addIssue({
          code: 'custom',
          path: ['rules', index, 'id'],
          message: 'Rule ids must be unique',
        })
      ruleIds.add(rule.id)
    }
    const entries = Object.entries(doc.placements)
    if (entries.length > MAX_PLACEMENTS)
      ctx.addIssue({
        code: 'custom',
        path: ['placements'],
        message: `At most ${MAX_PLACEMENTS} placements`,
      })
    for (const [key, placement] of entries) {
      if (new Set(placement.stacks).size !== placement.stacks.length)
        ctx.addIssue({
          code: 'custom',
          path: ['placements', key, 'stacks'],
          message: 'Repeated stack',
        })
      for (const id of placement.stacks)
        if (!ids.has(id))
          ctx.addIssue({
            code: 'custom',
            path: ['placements', key, 'stacks'],
            message: `Unknown stack ${id}`,
          })
      if (placement.members) {
        if (!key.startsWith('council:'))
          ctx.addIssue({
            code: 'custom',
            path: ['placements', key, 'members'],
            message: 'Only councils can be split',
          })
        const members = Object.entries(placement.members)
        if (members.length > MAX_COUNCIL_MEMBERS)
          ctx.addIssue({
            code: 'custom',
            path: ['placements', key, 'members'],
            message: `At most ${MAX_COUNCIL_MEMBERS} members`,
          })
        for (const [member, id] of members)
          if (!ids.has(id))
            ctx.addIssue({
              code: 'custom',
              path: ['placements', key, 'members', member],
              message: `Unknown stack ${id}`,
            })
      }
    }
  })

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: { path: string; message: string }[] }

export function validateStacksDoc(value: unknown): ValidationResult<StacksDoc> {
  const result = stacksDocSchema.safeParse(value)
  if (result.success) return { ok: true, value: result.data as StacksDoc }
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  }
}

const activityEventSchema = z.strictObject({
  at: isoString,
  type: z.enum(ACTIVITY_TYPES as [ActivityType, ...ActivityType[]]),
  stack: stackIdSchema.optional(),
  item: keySchema.optional(),
  detail: z.string().max(ACTIVITY_DETAIL_MAX).optional(),
})

export const stackActivitySchema = z.strictObject({
  stacks_schema_version: z.literal(STACKS_SCHEMA_VERSION),
  events: z.array(activityEventSchema).max(MAX_ACTIVITY_STORED),
  updated_at: isoString,
})

export function validateStackActivity(
  value: unknown,
): ValidationResult<StackActivityDoc> {
  const result = stackActivitySchema.safeParse(value)
  if (result.success)
    return { ok: true, value: result.data as StackActivityDoc }
  return {
    ok: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  }
}

/*
 * Fast structural readers for the connector Worker, where every millisecond
 * of CPU counts (9 ms per save). They accept exactly what the zod schemas
 * accept (tests/stacks.test.ts checks both on the same inputs) and copy only
 * known fields, so the result never holds undefined or extra keys.
 */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const KEY = /^(agent|skill|council):[a-z0-9]+(?:-[a-z0-9]+)*$/
const MEMBER_KEY = /^(agent|skill):[a-z0-9]+(?:-[a-z0-9]+)*$/
const RULE_ID = /^[a-z0-9-]+$/
const TAG = /^[a-z0-9][a-z0-9 .+#_-]*$/
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const isDate = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= 40 &&
  !Number.isNaN(Date.parse(value))
const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 40 && SLUG.test(value)
const onlyKeys = (value: Record<string, unknown>, allowed: readonly string[]) =>
  Object.keys(value).every((key) => allowed.includes(key))

function readWhen(value: unknown): RuleWhen | null {
  if (!isRecord(value)) return null
  const keys = Object.keys(value)
  if (keys.length !== 1) return null
  const v = value[keys[0]]
  switch (keys[0]) {
    case 'saved_from':
      return STACK_APPS.includes(v as StackApp)
        ? { saved_from: v as StackApp }
        : null
    case 'tag':
      return typeof v === 'string' && v.length <= 50 && TAG.test(v)
        ? { tag: v }
        : null
    case 'kind':
      return v === 'agent' || v === 'skill' || v === 'council'
        ? { kind: v }
        : null
    case 'needs':
      return STACK_CAPABILITIES.includes(v as StackCapability)
        ? { needs: v as StackCapability }
        : null
  }
  return null
}

/** validateStacksDoc's rules, without zod. Null when invalid. */
export function readStacksDoc(value: unknown): StacksDoc | null {
  if (
    !isRecord(value) ||
    !onlyKeys(value, [
      'stacks_schema_version',
      'stacks',
      'rules',
      'placements',
      'updated_at',
    ]) ||
    value.stacks_schema_version !== STACKS_SCHEMA_VERSION ||
    !Array.isArray(value.stacks) ||
    value.stacks.length > MAX_STACKS ||
    !Array.isArray(value.rules) ||
    value.rules.length > MAX_RULES ||
    !isRecord(value.placements) ||
    !isDate(value.updated_at)
  )
    return null
  const stacks: Stack[] = []
  const ids = new Set<string>()
  for (const raw of value.stacks) {
    if (
      !isRecord(raw) ||
      !onlyKeys(raw, [
        'id',
        'name',
        'app',
        'color',
        'capabilities',
        'last_read_at',
      ]) ||
      !isId(raw.id) ||
      ids.has(raw.id) ||
      typeof raw.name !== 'string' ||
      raw.name.trim().length < 1 ||
      raw.name.trim().length > STACK_NAME_MAX ||
      !STACK_APPS.includes(raw.app as StackApp) ||
      !STACK_COLORS.includes(raw.color as StackColor) ||
      !Array.isArray(raw.capabilities) ||
      raw.capabilities.length > STACK_CAPABILITIES.length ||
      new Set(raw.capabilities).size !== raw.capabilities.length ||
      !raw.capabilities.every((c) =>
        STACK_CAPABILITIES.includes(c as StackCapability),
      ) ||
      (raw.last_read_at !== undefined && !isDate(raw.last_read_at))
    )
      return null
    ids.add(raw.id)
    stacks.push({
      id: raw.id,
      name: raw.name.trim(),
      app: raw.app as StackApp,
      color: raw.color as StackColor,
      capabilities: [...(raw.capabilities as StackCapability[])],
      ...(raw.last_read_at !== undefined && {
        last_read_at: raw.last_read_at as string,
      }),
    })
  }
  const rules: StackRule[] = []
  const ruleIds = new Set<string>()
  for (const raw of value.rules) {
    if (
      !isRecord(raw) ||
      !onlyKeys(raw, ['id', 'when', 'to']) ||
      typeof raw.id !== 'string' ||
      raw.id.length < 1 ||
      raw.id.length > 40 ||
      !RULE_ID.test(raw.id) ||
      ruleIds.has(raw.id) ||
      !isId(raw.to) ||
      !ids.has(raw.to)
    )
      return null
    const when = readWhen(raw.when)
    if (!when) return null
    ruleIds.add(raw.id)
    rules.push({ id: raw.id, when, to: raw.to })
  }
  const entries = Object.entries(value.placements)
  if (entries.length > MAX_PLACEMENTS) return null
  const placements: Record<string, Placement> = {}
  for (const [key, raw] of entries) {
    if (
      key.length > 1600 ||
      !KEY.test(key) ||
      !isRecord(raw) ||
      !onlyKeys(raw, ['stacks', 'placed_by', 'members', 'updated_at']) ||
      !Array.isArray(raw.stacks) ||
      raw.stacks.length > MAX_STACKS ||
      new Set(raw.stacks).size !== raw.stacks.length ||
      !raw.stacks.every((id) => isId(id) && ids.has(id)) ||
      (raw.placed_by !== 'rule' && raw.placed_by !== 'user') ||
      !isDate(raw.updated_at)
    )
      return null
    let members: Record<string, string> | undefined
    if (raw.members !== undefined) {
      if (!isRecord(raw.members) || !key.startsWith('council:')) return null
      const list = Object.entries(raw.members)
      if (list.length > MAX_COUNCIL_MEMBERS) return null
      members = {}
      for (const [member, id] of list) {
        if (
          member.length > 1600 ||
          !MEMBER_KEY.test(member) ||
          !isId(id) ||
          !ids.has(id)
        )
          return null
        members[member] = id
      }
    }
    placements[key] = {
      stacks: [...(raw.stacks as string[])],
      placed_by: raw.placed_by,
      ...(members && { members }),
      updated_at: raw.updated_at,
    }
  }
  return {
    stacks_schema_version: STACKS_SCHEMA_VERSION,
    stacks,
    rules,
    placements: placements as StacksDoc['placements'],
    updated_at: value.updated_at,
  }
}

/** validateStackActivity's rules, without zod. Null when invalid. */
export function readStackActivity(value: unknown): StackActivityDoc | null {
  if (
    !isRecord(value) ||
    !onlyKeys(value, ['stacks_schema_version', 'events', 'updated_at']) ||
    value.stacks_schema_version !== STACKS_SCHEMA_VERSION ||
    !Array.isArray(value.events) ||
    value.events.length > MAX_ACTIVITY_STORED ||
    !isDate(value.updated_at)
  )
    return null
  const events: ActivityEvent[] = []
  for (const raw of value.events) {
    if (
      !isRecord(raw) ||
      !onlyKeys(raw, ['at', 'type', 'stack', 'item', 'detail']) ||
      !isDate(raw.at) ||
      !ACTIVITY_TYPES.includes(raw.type as ActivityType) ||
      (raw.stack !== undefined && !isId(raw.stack)) ||
      (raw.item !== undefined &&
        (typeof raw.item !== 'string' ||
          raw.item.length > 1600 ||
          !KEY.test(raw.item))) ||
      (raw.detail !== undefined &&
        (typeof raw.detail !== 'string' ||
          raw.detail.length > ACTIVITY_DETAIL_MAX))
    )
      return null
    events.push({
      at: raw.at,
      type: raw.type as ActivityType,
      ...(raw.stack !== undefined && { stack: raw.stack as string }),
      ...(raw.item !== undefined && { item: raw.item as ItemKey }),
      ...(raw.detail !== undefined && { detail: raw.detail as string }),
    })
  }
  return {
    stacks_schema_version: STACKS_SCHEMA_VERSION,
    events,
    updated_at: value.updated_at,
  }
}

export class StackLimitError extends Error {}

function assertCaps(doc: StacksDoc): StacksDoc {
  if (doc.stacks.length > MAX_STACKS)
    throw new StackLimitError(`You can have at most ${MAX_STACKS} stacks.`)
  if (doc.rules.length > MAX_RULES)
    throw new StackLimitError(`You can have at most ${MAX_RULES} rules.`)
  if (Object.keys(doc.placements).length > MAX_PLACEMENTS)
    throw new StackLimitError(
      `Stacks can place at most ${MAX_PLACEMENTS} items.`,
    )
  return doc
}

/* ---------- Host detection ---------- */

/**
 * The app behind a connector grant's host. Only hosts confirmed from real
 * grant records are mapped; anything else is "other" and lands in Unsorted.
 */
export function stackAppFromHost(host: string | null | undefined): StackApp {
  if (!host) return 'other'
  const value = host.toLowerCase().trim()
  if (value === 'claude.ai' || value.endsWith('.claude.ai')) return 'claude'
  if (value === 'chatgpt.com' || value.endsWith('.chatgpt.com'))
    return 'chatgpt'
  // Gemini's connector redirects (Google's connected-apps OAuth guide) and
  // Gemini CLI's. Confirm against a real grant in Settings > Connected apps.
  if (
    /^oauth-redirect(?:-sandbox|-test)?\.googleusercontent\.com$/.test(value) ||
    value === 'vertexaisearch.cloud.google.com'
  )
    return 'gemini'
  return 'other'
}

/* ---------- Items ---------- */

export interface StackCouncilMember {
  ref: { kind: 'agent' | 'skill'; id: string; version: string }
  role: string
  order: number
}

/** The slice of an agent, skill, or council that stacks need. */
export interface StackItem {
  kind: ItemKind
  id: string
  version: string
  name?: string
  description?: string
  tags?: readonly string[]
  origin_app?: string | null
  /**
   * Text scanned for app-specific tools (portability.ts). A function is
   * called only when a `needs` rule has to look, which keeps saves cheap.
   */
  text?: string | (() => string)
  /** Councils only. */
  members?: readonly StackCouncilMember[]
}

/** Capabilities an item needs, from the app-specific tools it names. */
export function itemNeeds(text: string | null | undefined): StackCapability[] {
  return unique(
    detectAppTools(text).flatMap((tool) => TOOL_CAPABILITIES[tool] ?? []),
  )
}

export function memberKey(member: StackCouncilMember): string {
  return `${member.ref.kind}:${member.ref.id}`
}

/* ---------- Creating a doc ---------- */

export function newStack(
  doc: StacksDoc | null,
  app: StackApp,
  name = APP_LABELS[app],
): Stack {
  return {
    id: newStackId(doc, name),
    name: name.trim().slice(0, STACK_NAME_MAX),
    app,
    color: APP_DEFAULTS[app].color,
    capabilities: [...APP_DEFAULTS[app].capabilities],
  }
}

/** The default rules: "saved from X -> X stack" for each detectable stack. */
export function defaultRules(stacks: readonly Stack[]): StackRule[] {
  const rules: StackRule[] = []
  const seen = new Set<StackApp>()
  for (const stack of stacks) {
    if (stack.app === 'other' || seen.has(stack.app)) continue
    seen.add(stack.app)
    rules.push({
      id: `r${rules.length + 1}`,
      when: { saved_from: stack.app },
      to: stack.id,
    })
  }
  return rules
}

export function emptyStacksDoc(now: number | Date | string): StacksDoc {
  return {
    stacks_schema_version: STACKS_SCHEMA_VERSION,
    stacks: [],
    rules: [],
    placements: {},
    updated_at: iso(now),
  }
}

/**
 * First run: a Claude stack and a ChatGPT stack, the default rules, and every
 * existing item placed by its origin_app. Items with no origin go to Unsorted.
 */
export function createStarterDoc(
  items: readonly StackItem[],
  now: number | Date | string,
  apps: readonly StackApp[] = ['claude', 'chatgpt'],
): StacksDoc {
  const at = iso(now)
  let doc = emptyStacksDoc(at)
  for (const app of apps)
    doc = { ...doc, stacks: [...doc.stacks, newStack(doc, app)] }
  doc = { ...doc, rules: defaultRules(doc.stacks) }
  const placements: Record<string, Placement> = {}
  for (const item of items.slice(0, MAX_PLACEMENTS)) {
    const origin = item.origin_app
    const target = doc.stacks.find((ai) => ai.app === origin)?.id
    placements[itemKey(item.kind, item.id)] = {
      stacks: target ? [target] : [],
      placed_by: 'rule',
      updated_at: at,
    }
  }
  return { ...doc, placements }
}

/* ---------- Routing ---------- */

function ruleMatches(
  when: RuleWhen,
  item: Pick<StackItem, 'kind' | 'tags' | 'text'>,
  savedFrom: StackApp,
): boolean {
  if ('saved_from' in when) return when.saved_from === savedFrom
  if ('tag' in when) return (item.tags ?? []).includes(when.tag)
  if ('kind' in when) return when.kind === item.kind
  const text = typeof item.text === 'function' ? item.text() : item.text
  return itemNeeds(text).includes(when.needs)
}

/**
 * Where a new item goes. A hand placement always wins. Otherwise rules top to
 * bottom, first match wins; with no matching rule, [] (Unsorted). There is no
 * hidden "same app" fallback: new documents get an explicit "saved from X"
 * rule per stack, so turning that rule off really stops auto-fill.
 */
export function routeNewItem(
  doc: StacksDoc,
  item: Pick<StackItem, 'kind' | 'id' | 'tags' | 'text'>,
  savedFrom: StackApp,
): string[] {
  const existing = placementOf(doc, itemKey(item.kind, item.id))
  if (existing?.placed_by === 'user') return ordered(doc, existing.stacks)
  for (const rule of doc.rules)
    if (stackById(doc, rule.to) && ruleMatches(rule.when, item, savedFrom))
      return [rule.to]
  return []
}

/** routeNewItem plus the write: returns the new doc and the stacks chosen. */
export function placeNewItem(
  doc: StacksDoc,
  item: Pick<StackItem, 'kind' | 'id' | 'tags' | 'text'>,
  savedFrom: StackApp,
  now: number | Date | string,
): { doc: StacksDoc; stacks: string[] } {
  const key = itemKey(item.kind, item.id)
  const existing = placementOf(doc, key)
  const stacks = routeNewItem(doc, item, savedFrom)
  if (existing?.placed_by === 'user') return { doc, stacks }
  const at = iso(now)
  const next: StacksDoc = {
    ...doc,
    placements: {
      ...doc.placements,
      [key]: { stacks, placed_by: 'rule', updated_at: at },
    },
    updated_at: at,
  }
  return { doc: assertCaps(next), stacks }
}

/* ---------- Moves ---------- */

function withPlacement(
  doc: StacksDoc,
  key: ItemKey,
  change: (current: Placement) => Placement,
  now: number | Date | string,
): StacksDoc {
  const at = iso(now)
  const current = placementOf(doc, key) ?? {
    stacks: [],
    placed_by: 'rule' as const,
    updated_at: at,
  }
  const changed = change(current)
  const next: StacksDoc = {
    ...doc,
    placements: {
      ...doc.placements,
      [key]: {
        ...changed,
        stacks: ordered(doc, changed.stacks),
        updated_at: at,
      },
    },
    updated_at: at,
  }
  return assertCaps(next)
}

function requireStack(doc: StacksDoc, id: string) {
  if (!stackById(doc, id)) throw new Error(`There is no stack "${id}".`)
}

/**
 * Move an item from one stack (or Unsorted, with from = null) to another. A
 * council's split follows it: members that ran on `from` now run on `to`.
 */
export function moveItem(
  doc: StacksDoc,
  key: ItemKey,
  from: string | null,
  to: string,
  now: number | Date | string,
): StacksDoc {
  requireStack(doc, to)
  return withPlacement(
    doc,
    key,
    (current) => {
      const members = current.members
        ? Object.fromEntries(
            Object.entries(current.members).map(([member, stack]) => [
              member,
              stack === from ? to : stack,
            ]),
          )
        : undefined
      return {
        ...current,
        stacks: unique([...current.stacks.filter((id) => id !== from), to]),
        ...(members && { members }),
        placed_by: 'user',
      }
    },
    now,
  )
}

/** Keep an item where it is and also put it on another stack. */
export function copyItem(
  doc: StacksDoc,
  key: ItemKey,
  to: string,
  now: number | Date | string,
): StacksDoc {
  requireStack(doc, to)
  return withPlacement(
    doc,
    key,
    (current) => ({
      ...current,
      stacks: unique([...current.stacks, to]),
      placed_by: 'user',
    }),
    now,
  )
}

/** Take an item off one stack. With no stack left it is Unsorted. */
export function removeFromStack(
  doc: StacksDoc,
  key: ItemKey,
  stackId: string,
  now: number | Date | string,
): StacksDoc {
  return withPlacement(
    doc,
    key,
    (current) => {
      const members = current.members
        ? Object.fromEntries(
            Object.entries(current.members).filter(
              ([, stack]) => stack !== stackId,
            ),
          )
        : undefined
      const { members: _drop, ...rest } = current
      void _drop
      return {
        ...rest,
        stacks: current.stacks.filter((id) => id !== stackId),
        ...(members && Object.keys(members).length > 0 && { members }),
        placed_by: 'user',
      }
    },
    now,
  )
}

/**
 * Delete a stack. Its items fall back to Unsorted (or stay on their other
 * stacks); nothing vanishes. Rules that pointed at it are removed.
 */
export function deleteStack(
  doc: StacksDoc,
  stackId: string,
  now: number | Date | string,
): StacksDoc {
  const at = iso(now)
  const placements: Record<string, Placement> = {}
  for (const [key, placement] of Object.entries(doc.placements)) {
    const members = placement.members
      ? Object.fromEntries(
          Object.entries(placement.members).filter(
            ([, stack]) => stack !== stackId,
          ),
        )
      : undefined
    const touched =
      placement.stacks.includes(stackId) ||
      (placement.members && Object.values(placement.members).includes(stackId))
    const { members: _drop, ...rest } = placement
    void _drop
    placements[key] = touched
      ? {
          ...rest,
          stacks: placement.stacks.filter((id) => id !== stackId),
          ...(members && Object.keys(members).length > 0 && { members }),
          updated_at: at,
        }
      : placement
  }
  return {
    ...doc,
    stacks: doc.stacks.filter(({ id }) => id !== stackId),
    rules: doc.rules.filter(({ to }) => to !== stackId),
    placements,
    updated_at: at,
  }
}

/**
 * Put one council member on a stack, or clear it (stackId = null). The
 * council's stacks become the stacks its members run on. The council record
 * itself never changes.
 */
export function setCouncilMember(
  doc: StacksDoc,
  councilId: string,
  member: string,
  stackId: string | null,
  now: number | Date | string,
): StacksDoc {
  if (stackId) requireStack(doc, stackId)
  if (!memberKeySchema.safeParse(member).success)
    throw new Error(`"${member}" is not a member reference.`)
  const key = itemKey('council', councilId)
  const current = placementOf(doc, key)
  const members = { ...(current?.members ?? {}) }
  if (stackId) members[member] = stackId
  else delete members[member]
  return setCouncilSplit(doc, councilId, members, now)
}

/** Replace a council's whole split at once (the split editor's Save). */
export function setCouncilSplit(
  doc: StacksDoc,
  councilId: string,
  members: Record<string, string>,
  now: number | Date | string,
): StacksDoc {
  for (const stack of Object.values(members)) requireStack(doc, stack)
  if (Object.keys(members).length > MAX_COUNCIL_MEMBERS)
    throw new StackLimitError(
      `A council has at most ${MAX_COUNCIL_MEMBERS} members.`,
    )
  const key = itemKey('council', councilId)
  return withPlacement(
    doc,
    key,
    (current) => {
      const { members: _drop, ...rest } = current
      void _drop
      const assigned = unique(Object.values(members))
      return {
        ...rest,
        stacks: assigned.length ? assigned : current.stacks,
        ...(Object.keys(members).length > 0 && { members: { ...members } }),
        placed_by: 'user',
      }
    },
    now,
  )
}

/* ---------- Stacks and rules ---------- */

export type StackStart =
  | { mode: 'empty' }
  | { mode: 'copy'; from: string }
  | { mode: 'tag'; tag: string }

/** Add a stack, its default rule, and its starting items. */
export function addStack(
  doc: StacksDoc,
  input: Omit<Stack, 'id' | 'last_read_at'>,
  start: StackStart,
  items: readonly StackItem[],
  now: number | Date | string,
): { doc: StacksDoc; stack: Stack } {
  const at = iso(now)
  const stack: Stack = {
    id: newStackId(doc, input.name),
    name: input.name.trim().slice(0, STACK_NAME_MAX),
    app: input.app,
    color: input.color,
    capabilities: unique(input.capabilities),
  }
  let next: StacksDoc = { ...doc, stacks: [...doc.stacks, stack] }
  if (
    stack.app !== 'other' &&
    !doc.rules.some(
      ({ when }) => 'saved_from' in when && when.saved_from === stack.app,
    )
  )
    next = {
      ...next,
      rules: [
        ...next.rules,
        { id: newRuleId(next), when: { saved_from: stack.app }, to: stack.id },
      ],
    }
  if (start.mode !== 'empty') {
    const placements = { ...next.placements }
    const keys =
      start.mode === 'copy'
        ? Object.entries(next.placements)
            .filter(([, placement]) => placement.stacks.includes(start.from))
            .map(([key]) => key as ItemKey)
        : items
            .filter((item) => (item.tags ?? []).includes(start.tag))
            .map((item) => itemKey(item.kind, item.id))
    for (const key of keys) {
      const current = placementOf(next, key)
      placements[key] = {
        ...(current ?? { placed_by: 'user' }),
        stacks: unique([...(current?.stacks ?? []), stack.id]),
        placed_by: 'user',
        updated_at: at,
      }
    }
    next = { ...next, placements }
  }
  return { doc: assertCaps({ ...next, updated_at: at }), stack }
}

/** Change a stack's name, app, color, or capabilities. */
export function updateStack(
  doc: StacksDoc,
  stackId: string,
  patch: Partial<Omit<Stack, 'id'>>,
  now: number | Date | string,
): StacksDoc {
  requireStack(doc, stackId)
  const next: StacksDoc = {
    ...doc,
    stacks: doc.stacks.map((stack) =>
      stack.id === stackId
        ? {
            ...stack,
            ...patch,
            ...(patch.name !== undefined && {
              name: patch.name.trim().slice(0, STACK_NAME_MAX),
            }),
            ...(patch.capabilities && {
              capabilities: unique(patch.capabilities),
            }),
          }
        : stack,
    ),
    updated_at: iso(now),
  }
  const result = validateStacksDoc(next)
  if (!result.ok) throw new Error(result.issues[0].message)
  return next
}

export function addRule(
  doc: StacksDoc,
  when: RuleWhen,
  to: string,
  now: number | Date | string,
): StacksDoc {
  requireStack(doc, to)
  return assertCaps({
    ...doc,
    rules: [...doc.rules, { id: newRuleId(doc), when, to }],
    updated_at: iso(now),
  })
}

export function removeRule(
  doc: StacksDoc,
  ruleId: string,
  now: number | Date | string,
): StacksDoc {
  return {
    ...doc,
    rules: doc.rules.filter(({ id }) => id !== ruleId),
    updated_at: iso(now),
  }
}

/** Move a rule up (-1) or down (+1), or to an index. */
export function moveRule(
  doc: StacksDoc,
  ruleId: string,
  target: number,
  now: number | Date | string,
  relative = true,
): StacksDoc {
  const index = doc.rules.findIndex(({ id }) => id === ruleId)
  if (index < 0) return doc
  const to = Math.max(
    0,
    Math.min(doc.rules.length - 1, relative ? index + target : target),
  )
  if (to === index) return doc
  const rules = [...doc.rules]
  const [rule] = rules.splice(index, 1)
  rules.splice(to, 0, rule)
  return { ...doc, rules, updated_at: iso(now) }
}

export function ruleLabel(when: RuleWhen): string {
  if ('saved_from' in when) return `Saved from ${APP_LABELS[when.saved_from]}`
  if ('tag' in when) return `Tagged ${when.tag}`
  if ('kind' in when)
    return when.kind === 'agent'
      ? 'Any agent'
      : when.kind === 'skill'
        ? 'Any skill'
        : 'Any council'
  return `Needs to ${CAPABILITY_LABELS[when.needs]}`
}

/** The rules that send items to one stack. */
export function rulesFor(doc: StacksDoc, stackId: string): StackRule[] {
  return doc.rules.filter(({ to }) => to === stackId)
}

/** Record that an AI read its stack. Returns null when throttled. */
export function markStackRead(
  doc: StacksDoc,
  stackId: string,
  now: number,
): StacksDoc | null {
  const stack = stackById(doc, stackId)
  if (!stack) return null
  const last = stack.last_read_at ? Date.parse(stack.last_read_at) : 0
  if (now - last < READ_THROTTLE_MS) return null
  return {
    ...doc,
    stacks: doc.stacks.map((item) =>
      item.id === stackId ? { ...item, last_read_at: iso(now) } : item,
    ),
    updated_at: iso(now),
  }
}

/* ---------- Views over the doc ---------- */

/** Items on a stack, Unsorted (stackId = null), in the given item order. */
export function itemsOn<T extends Pick<StackItem, 'kind' | 'id'>>(
  doc: StacksDoc,
  stackId: string | null,
  items: readonly T[],
): T[] {
  return items.filter((item) => {
    const stacks = ordered(
      doc,
      placementOf(doc, itemKey(item.kind, item.id))?.stacks ?? [],
    )
    return stackId === null ? stacks.length === 0 : stacks.includes(stackId)
  })
}

export function coverage(
  doc: StacksDoc,
  items: readonly Pick<StackItem, 'kind' | 'id'>[],
): { covered: number; total: number } {
  const unsorted = itemsOn(doc, null, items).length
  return { covered: items.length - unsorted, total: items.length }
}

/* ---------- Councils ---------- */

export interface CouncilPartMember {
  key: string
  role: string
  stack: string | null
}

export interface CouncilStage {
  order: number
  members: CouncilPartMember[]
  /** Stack ids this stage runs on, in display order. */
  stacks: string[]
}

export interface CouncilHandoff {
  from_stage: number
  to_stage: number
  from_stack: string
  to_stack: string
}

export interface CouncilParts {
  council: string
  stages: CouncilStage[]
  /** Per stack: the stages and members it runs. */
  by_stack: { stack: string; stages: number[]; members: string[] }[]
  handoffs: CouncilHandoff[]
  /** True when more than one stack runs part of the council. */
  split: boolean
}

/** The stack a council member runs on, or null. */
export function memberStack(
  doc: StacksDoc,
  placement: Placement | undefined,
  key: string,
): string | null {
  const explicit = placement?.members?.[key]
  if (explicit && stackById(doc, explicit)) return explicit
  return ordered(doc, placement?.stacks ?? [])[0] ?? null
}

/**
 * Per stack, which stages and members it runs, and the handoffs between
 * stages: a handoff exists wherever stage N and stage N+1 are on different
 * stacks. An unsplit council kept on several stacks runs whole on each.
 */
export function councilParts(
  doc: StacksDoc,
  council: Pick<StackItem, 'id'> & { members: readonly StackCouncilMember[] },
): CouncilParts {
  const placement = placementOf(doc, itemKey('council', council.id))
  const split =
    !!placement?.members && Object.keys(placement.members).length > 0
  const orders = unique(council.members.map(({ order }) => order)).sort(
    (a, b) => a - b,
  )
  const whole = split ? [] : ordered(doc, placement?.stacks ?? [])
  const stages: CouncilStage[] = orders.map((order) => {
    const members = council.members
      .filter((member) => member.order === order)
      .map((member) => {
        const key = memberKey(member)
        return {
          key,
          role: member.role,
          stack: split ? memberStack(doc, placement, key) : (whole[0] ?? null),
        }
      })
    return {
      order,
      members,
      stacks: split
        ? ordered(
            doc,
            members.flatMap(({ stack }) => (stack ? [stack] : [])),
          )
        : whole,
    }
  })
  const handoffs: CouncilHandoff[] = []
  if (split)
    for (let index = 0; index + 1 < stages.length; index++) {
      const from = stages[index]
      const to = stages[index + 1]
      for (const a of from.stacks)
        for (const b of to.stacks)
          if (a !== b)
            handoffs.push({
              from_stage: from.order,
              to_stage: to.order,
              from_stack: a,
              to_stack: b,
            })
    }
  const stackIds = ordered(
    doc,
    stages.flatMap(({ stacks }) => stacks),
  )
  const by_stack = stackIds.map((stack) => ({
    stack,
    stages: stages
      .filter(({ stacks }) => stacks.includes(stack))
      .map(({ order }) => order),
    members: split
      ? stages.flatMap(({ members }) =>
          members.filter((m) => m.stack === stack).map(({ key }) => key),
        )
      : stages.flatMap(({ members }) => members.map(({ key }) => key)),
  }))
  return {
    council: council.id,
    stages,
    by_stack,
    handoffs,
    split: stackIds.length > 1 && split,
  }
}

export interface SplitWarning {
  code: 'stage_split' | 'no_stack' | 'missing_capability'
  message: string
  stage?: number
  member?: string
  stack?: string
  capability?: StackCapability
}

function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

function memberName(key: string) {
  return key.slice(key.indexOf(':') + 1)
}

/**
 * Problems with a council's split: one stage on several stacks (the user
 * starts each one), members with no stack, and members that need a
 * capability their stack lacks. memberTexts maps member keys to item text.
 */
export function splitWarnings(
  council: Pick<StackItem, 'id'> & { members: readonly StackCouncilMember[] },
  placement: Placement | undefined,
  stacks: readonly Stack[],
  memberTexts: Readonly<Record<string, string>> = {},
): SplitWarning[] {
  const doc: StacksDoc = {
    ...emptyStacksDoc(0),
    stacks: [...stacks],
    placements: placement
      ? ({
          [itemKey('council', council.id)]: placement,
        } as StacksDoc['placements'])
      : {},
  }
  const parts = councilParts(doc, council)
  const name = (id: string) => stackById(doc, id)?.name ?? id
  const warnings: SplitWarning[] = []
  for (const stage of parts.stages) {
    if (stage.stacks.length > 1)
      warnings.push({
        code: 'stage_split',
        stage: stage.order,
        message: `Stage ${stage.order} runs on ${listNames(stage.stacks.map(name))}. You will start ${stage.stacks.length === 2 ? 'both' : 'each one'} yourself.`,
      })
    for (const member of stage.members) {
      if (!member.stack) {
        warnings.push({
          code: 'no_stack',
          stage: stage.order,
          member: member.key,
          message: `${memberName(member.key)} has no stack, so no AI will run it.`,
        })
        continue
      }
      const stack = stackById(doc, member.stack)
      if (!stack) continue
      for (const capability of itemNeeds(memberTexts[member.key]))
        if (!stack.capabilities.includes(capability))
          warnings.push({
            code: 'missing_capability',
            stage: stage.order,
            member: member.key,
            stack: stack.id,
            capability,
            message: `${memberName(member.key)} needs to ${CAPABILITY_LABELS[capability]}, and ${stack.name} is not set up to.`,
          })
    }
  }
  return warnings
}

/** The passing capability checks, for the split editor ("Gemini can read files"). */
export function capabilityChecks(
  council: Pick<StackItem, 'id'> & { members: readonly StackCouncilMember[] },
  placement: Placement | undefined,
  stacks: readonly Stack[],
  memberTexts: Readonly<Record<string, string>> = {},
): string[] {
  const doc: StacksDoc = {
    ...emptyStacksDoc(0),
    stacks: [...stacks],
    placements: placement
      ? ({
          [itemKey('council', council.id)]: placement,
        } as StacksDoc['placements'])
      : {},
  }
  const checks = new Set<string>()
  for (const stage of councilParts(doc, council).stages)
    for (const member of stage.members) {
      const stack = member.stack ? stackById(doc, member.stack) : undefined
      if (!stack) continue
      for (const capability of itemNeeds(memberTexts[member.key]))
        if (stack.capabilities.includes(capability))
          checks.add(`${stack.name} can ${CAPABILITY_LABELS[capability]}`)
    }
  return [...checks]
}

/* ---------- The brief ---------- */

function stagesText(stages: readonly number[]): string {
  return stages.length === 1
    ? `stage ${stages[0]}`
    : `stages ${listNames(stages.map(String))}`
}

/** One brief line for a council on a stack, or null when it runs none of it. */
export function councilBriefLine(
  doc: StacksDoc,
  stackId: string,
  council: StackItem & { members: readonly StackCouncilMember[] },
): string | null {
  const parts = councilParts(doc, council)
  const mine = parts.by_stack.find(({ stack }) => stack === stackId)
  if (!mine) return null
  if (!parts.split) return `- ${council.id}@${council.version}`
  const name = (id: string) => stackById(doc, id)?.name ?? id
  const partial = mine.stages
    .map((order) => parts.stages.find((stage) => stage.order === order)!)
    .filter((stage) => stage.members.some(({ stack }) => stack !== stackId))
  const scope =
    partial.length > 0
      ? ` (${listNames(
          partial.flatMap(({ members }) =>
            members
              .filter(({ stack }) => stack === stackId)
              .map(({ key }) => memberName(key)),
          ),
        )} only)`
      : ''
  const sentences: string[] = []
  const incoming = parts.handoffs.filter(({ to_stack }) => to_stack === stackId)
  const outgoing = parts.handoffs.filter(
    ({ from_stack }) => from_stack === stackId,
  )
  if (incoming.length) {
    const first = incoming[0]
    const from = listNames(
      unique(
        incoming
          .filter(({ to_stage }) => to_stage === first.to_stage)
          .map(({ from_stack }) => name(from_stack)),
      ),
    )
    sentences.push(
      `Ask the user for stage ${first.from_stage}'s output from ${from} first.`,
    )
  }
  if (outgoing.length) {
    const last = outgoing.at(-1)!
    const to = listNames(
      unique(
        outgoing
          .filter(({ to_stage }) => to_stage === last.to_stage)
          .map(({ to_stack }) => name(to_stack)),
      ),
    )
    sentences.push(
      `Tell the user when you finish so they can start stage ${last.to_stage} on ${to}. Give them your output to paste there.`,
    )
  }
  const tail = sentences.length ? ` ${sentences.join(' ')}` : ''
  return `- ${council.id}: ${stagesText(mine.stages)}${scope}.${tail}`
}

/**
 * The markdown an AI reads at the start of a task: the items it covers, its
 * part of each council, and what to do about everything else.
 */
export function buildStackBrief(
  doc: StacksDoc,
  stackId: string,
  items: readonly StackItem[],
  councils: readonly (StackItem & {
    members: readonly StackCouncilMember[]
  })[] = items.filter(
    (item): item is StackItem & { members: readonly StackCouncilMember[] } =>
      item.kind === 'council' && Array.isArray(item.members),
  ),
): string {
  const stack = stackById(doc, stackId)
  if (!stack) throw new Error(`There is no stack "${stackId}".`)
  const on = itemsOn(doc, stackId, items)
  const skills = on.filter(({ kind }) => kind === 'skill')
  const agents = on.filter(({ kind }) => kind === 'agent')
  const councilLines = councils
    .map((council) => councilBriefLine(doc, stackId, council))
    .filter((line): line is string => line !== null)
  const count = skills.length + agents.length + councilLines.length
  const lines = [
    `# Your AgentLemon stack: ${stack.name}`,
    count === 0
      ? 'You cover no items yet.'
      : `You cover the ${count === 1 ? 'item' : `${count} items`} below. When the user asks for one, load it with get_item and run it here.`,
  ]
  if (count > 0) lines.push('')
  if (skills.length)
    lines.push('Skills', ...skills.map((i) => `- ${i.id}@${i.version}`))
  if (agents.length)
    lines.push('Agents', ...agents.map((i) => `- ${i.id}@${i.version}`))
  if (councilLines.length)
    lines.push('Councils (your part only)', ...councilLines)
  lines.push(
    '',
    'Not on this list? Tell the user which stack covers it, and ask before running it.',
  )
  return lines.join('\n')
}

/* ---------- Activity log ---------- */

export function emptyActivity(now: number | Date | string): StackActivityDoc {
  return {
    stacks_schema_version: STACKS_SCHEMA_VERSION,
    events: [],
    updated_at: iso(now),
  }
}

/** Append one event, keeping the newest 300 (oldest first). */
export function appendActivity(
  doc: StackActivityDoc | null,
  event: ActivityEvent,
): StackActivityDoc {
  const clean: ActivityEvent = {
    at: event.at,
    type: event.type,
    ...(event.stack && { stack: event.stack }),
    ...(event.item && { item: event.item }),
    ...(event.detail && { detail: event.detail.slice(0, ACTIVITY_DETAIL_MAX) }),
  }
  const events = [...(doc?.events ?? []), clean]
  return {
    stacks_schema_version: STACKS_SCHEMA_VERSION,
    events: events.slice(-MAX_ACTIVITY),
    updated_at: event.at,
  }
}

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

function ageOf(event: ActivityEvent, now: number) {
  const at = Date.parse(event.at)
  return Number.isNaN(at) ? Infinity : now - at
}

export interface ActivityMetrics {
  loads_24h: number
  saves_7d: number
  handoffs_7d: number
  /** Loads per hour, oldest first, 24 entries. */
  loads_spark: number[]
  /** Saves per day, oldest first, 7 entries. */
  saves_spark: number[]
  /** Handoffs per day, oldest first, 7 entries. */
  handoffs_spark: number[]
}

export function activityMetrics(
  events: readonly ActivityEvent[],
  now: number,
): ActivityMetrics {
  const loads_spark = Array<number>(24).fill(0)
  const saves_spark = Array<number>(7).fill(0)
  const handoffs_spark = Array<number>(7).fill(0)
  for (const event of events) {
    const age = ageOf(event, now)
    if (age < 0) continue
    if (event.type === 'load' && age < DAY)
      loads_spark[23 - Math.floor(age / HOUR)]++
    if (event.type === 'save' && age < 7 * DAY)
      saves_spark[6 - Math.floor(age / DAY)]++
    if (event.type === 'handoff' && age < 7 * DAY)
      handoffs_spark[6 - Math.floor(age / DAY)]++
  }
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
  return {
    loads_24h: sum(loads_spark),
    saves_7d: sum(saves_spark),
    handoffs_7d: sum(handoffs_spark),
    loads_spark,
    saves_spark,
    handoffs_spark,
  }
}

export interface HourBucket {
  total: number
  loads: number
  saves: number
  handoffs: number
}

/**
 * 24 hourly buckets per stack, oldest first; index 23 is the current hour.
 * Events with no stack are left out.
 */
export function hourlyBuckets(
  events: readonly ActivityEvent[],
  stacks: readonly Pick<Stack, 'id'>[],
  now: number,
): Record<string, HourBucket[]> {
  const result: Record<string, HourBucket[]> = {}
  for (const { id } of stacks)
    result[id] = Array.from({ length: 24 }, () => ({
      total: 0,
      loads: 0,
      saves: 0,
      handoffs: 0,
    }))
  for (const event of events) {
    if (!event.stack || !result[event.stack]) continue
    const age = ageOf(event, now)
    if (age < 0 || age >= DAY) continue
    const bucket = result[event.stack][23 - Math.floor(age / HOUR)]
    bucket.total++
    if (event.type === 'load') bucket.loads++
    if (event.type === 'save') bucket.saves++
    if (event.type === 'handoff') bucket.handoffs++
  }
  return result
}

/** Loads per stack in the last 24 hours. */
export function loadsByStack(
  events: readonly ActivityEvent[],
  now: number,
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const event of events)
    if (event.type === 'load' && event.stack && ageOf(event, now) < DAY)
      counts[event.stack] = (counts[event.stack] ?? 0) + 1
  return counts
}

export const FEED_TAGS: Record<ActivityType, string> = {
  load: 'LOAD',
  read: 'READ',
  save: 'SAVE',
  move: 'MOVE',
  split: 'SPLIT',
  handoff: 'HANDOFF',
  warn: 'WARN',
}

export interface FeedRow {
  key: string
  at: string
  type: ActivityType
  tag: string
  text: string
  stack?: string
  item?: ItemKey
}

/** Feed rows, newest first. */
export function feedRows(
  events: readonly ActivityEvent[],
  doc: Pick<StacksDoc, 'stacks'>,
  limit = 50,
): FeedRow[] {
  const who = (event: ActivityEvent) =>
    (event.stack && doc.stacks.find(({ id }) => id === event.stack)?.name) ||
    event.detail ||
    'An AI'
  const what = (event: ActivityEvent) =>
    event.item ? memberName(event.item) : 'an item'
  const rows: FeedRow[] = []
  // Keys come from the event itself, not its place in the log, so a row
  // keeps its key when older events are trimmed or new ones arrive.
  const used = new Map<string, number>()
  for (
    let index = events.length - 1;
    index >= 0 && rows.length < limit;
    index--
  ) {
    const event = events[index]
    let text: string
    switch (event.type) {
      case 'load':
        text = `${who(event)} loaded ${what(event)}`
        break
      case 'read':
        text = `${who(event)} read its stack`
        break
      case 'save':
        text = event.stack
          ? `Saved ${what(event)} into the ${who(event)} stack`
          : `Saved ${what(event)}${event.detail ? ` from ${event.detail}` : ''} to Not in an AI yet`
        break
      case 'move':
        text = event.stack
          ? `${event.detail === 'copy' ? 'Also kept' : 'Moved'} ${what(event)} ${event.detail === 'copy' ? 'on' : 'to'} ${who({ ...event, detail: undefined })}`
          : `Moved ${what(event)} to Not in an AI yet`
        break
      case 'split':
        text = `Split ${what(event)}${event.detail ? ` across ${event.detail}` : ''}`
        break
      case 'handoff':
        text = `Handoff on ${what(event)}${event.detail ? `: ${event.detail}` : ''}`
        break
      case 'warn':
        text = event.detail ?? `Check ${what(event)}`
        break
    }
    const base = `${event.at}|${event.type}|${event.stack ?? ''}|${event.item ?? ''}`
    const repeat = used.get(base) ?? 0
    used.set(base, repeat + 1)
    rows.push({
      key: repeat ? `${base}|${repeat}` : base,
      at: event.at,
      type: event.type,
      tag: FEED_TAGS[event.type],
      text,
      ...(event.stack && { stack: event.stack }),
      ...(event.item && { item: event.item }),
    })
  }
  return rows
}

/**
 * An item got a new web address (a private skill claiming its public one):
 * its placement follows it. Nothing changes when the old key has none.
 */
export function renameItem(
  doc: StacksDoc,
  from: ItemKey,
  to: ItemKey,
  now: number | Date | string,
): StacksDoc {
  if (from === to) return doc
  const placement = placementOf(doc, from)
  const updated_at = new Date(now).toISOString()
  const placements = { ...doc.placements }
  let changed = false
  if (placement) {
    delete placements[from]
    placements[to] = { ...placement, updated_at }
    changed = true
  }
  for (const [key, current] of Object.entries(placements)) {
    if (!current.members || !Object.hasOwn(current.members, from)) continue
    const members = { ...current.members, [to]: current.members[from] }
    delete members[from]
    placements[key as ItemKey] = { ...current, members, updated_at }
    changed = true
  }
  return changed ? assertCaps({ ...doc, placements }) : doc
}
