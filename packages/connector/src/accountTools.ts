import {
  councilManifestSchema,
  findCouncilsPinningItem,
  formatCouncilRef as formatCouncilItem,
  validateCouncilRecord,
} from '../../../src/lib/councilSchema'
import {
  hiddenId,
  idWithHandle,
  isReservedId,
  reservedIdMessage,
} from '../../../src/lib/reservedIds'
import { retiredPath, type RetiredKind } from '../../../src/lib/retiredAddress'
import { lintCouncil } from '../../../src/services/councilSafety'
import { formatItemRef } from '../../../src/lib/skillSchema'
import type { ItemRef } from '../../../src/types/skill'
import type { Tool } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import {
  agentIdSchema,
  manifestSchema,
  versionSchema,
} from '../../../src/lib/manifestSchema'
import {
  skillManifestSchema,
  validateSkillManifest,
} from '../../../src/lib/skillSchema'
import { lintManifest, lintSkill } from '../../../src/lib/safetyLinter'
import { LINK_ORIGIN, READ, WRITE } from '../../../src/services/connectorConfig'
import type { AgentManifest, AgentRecord } from '../../../src/types/agent'
import type {
  CouncilIndexEntry,
  CouncilRecord,
} from '../../../src/types/council'
import type { SkillManifest, SkillRecord } from '../../../src/types/skill'
import {
  buildAgentRecord,
  buildCouncilEdit,
  buildSkillRecord,
} from '../../../src/services/itemRecords'
import {
  BLUEPRINT_NOTICE,
  jsonResult,
  renderBlueprint,
  SCRIPT_WARNING,
  scriptPaths,
} from '../../mcp-server/src/shared'
import { FirestoreError, identity, type Firestore } from './firebase'
import type { Access } from './oauth'
import type { Grant } from './grants'
import {
  clientOriginApp,
  createPortabilityBlock,
  extractItemText,
  readToolsList,
  type OriginApp,
} from '../../../src/lib/portability'
import { MAX_PLACEMENTS } from '../../../src/lib/stacks'
import type { ItemKey } from '../../../src/types/stack'
import {
  getMyStack,
  getMyStackArgs,
  logLoad,
  placeSavedItems,
  NOTICES_INSTRUCTION,
  readNotices,
  updateBookmark,
  updateBookmarkArgs,
  type OwnItem,
} from './stacks'
import { LOCKED_MESSAGE, readLocks } from './locked'
import {
  assessReadiness,
  type SelfContainedWarning,
} from '../../../src/lib/selfContained'

const kind = z.enum(['agent', 'skill', 'council'])
const visibility = z.enum(['public', 'friends', 'private'])
const empty = z.strictObject({})
const listArgs = z.strictObject({
  kind: kind.optional(),
  visibility: visibility.optional(),
  cursor: z.string().max(1600).optional(),
  limit: z.number().int().min(1).max(25).optional(),
})
const getArgs = z.strictObject({
  kind,
  id: agentIdSchema,
  version: versionSchema.optional(),
})
const agentInput = manifestSchema.partial({
  author: true,
  visibility: true,
  stats: true,
})
const skillInput = skillManifestSchema.partial({
  author: true,
  visibility: true,
  stats: true,
})
const save_anyway = z.boolean().optional()
const as_new_version = z.boolean().optional()
const memberAgentArgs = z.strictObject({ manifest: agentInput })
const memberSkillArgs = z.strictObject({ skill: skillInput })
const saveAgentArgs = memberAgentArgs.extend({ save_anyway, as_new_version })
const saveSkillArgs = memberSkillArgs.extend({ save_anyway, as_new_version })
const saveCouncilArgs = z.strictObject({
  save_anyway,
  as_new_version,
  manifest: councilManifestSchema
    .omit({ origin_app: true })
    .partial({ author: true, visibility: true, stats: true }),
  member_items: z
    .array(
      z.discriminatedUnion('kind', [
        memberAgentArgs.extend({ kind: z.literal('agent') }),
        memberSkillArgs.extend({ kind: z.literal('skill') }),
      ]),
    )
    .max(20)
    .optional(),
})
const cursorSchema = z.strictObject({
  kind,
  after: agentIdSchema.optional(),
  filter: kind.optional(),
  visibility: visibility.optional(),
})
const metadataFields = [
  'id',
  'name',
  'version',
  'description',
  'visibility',
  'review_status',
  'stats.updated_at',
  'saved_from_chat',
  'origin_app',
]
export const MAX_AGENT_BYTES = 200 * 1024
export const INLINE_LINT_BYTES = 12 * 1024
const encoder = new TextEncoder()

function tool(
  name: string,
  title: string,
  scope: string,
  description: string,
  schema: z.ZodObject,
): Tool & { securitySchemes: { type: string; scopes: string[] }[] } {
  const writes = scope === WRITE
  const securitySchemes = [{ type: 'oauth2', scopes: [scope] }]
  return {
    name,
    title,
    description,
    inputSchema: z.toJSONSchema(schema) as Tool['inputSchema'],
    annotations: {
      title,
      readOnlyHint: !writes,
      destructiveHint: writes,
      openWorldHint: false,
      idempotentHint: !writes,
    },
    securitySchemes,
    _meta: { securitySchemes },
  }
}

const saveDescription =
  'The user’s save request is confirmation. For a new item, make the ID from its name (lowercase words joined by hyphens), tell the user the ID you picked, and use theirs if they want another; names may repeat, IDs may not. First call list_my_items and compare names and descriptions as well as IDs. Ask whether to update or keep both when an item already exists. Use as_new_version: true with the same ID to update a private item you own in place. Earlier text is not kept. Tell the user about any pinned_councils returned for an agent or skill. Edit public or friends items on the site, where public versions go through review. Copy files exactly and declare anything you cannot reach in NOT-PACKAGED.md or the Not packaged instructions section. For a skill, also add a root reference file TOOLS.md that names the AI or app you are saving from and lists every tool the skill uses, one per line with a short note on what it does there; another AI reads it to map those tools to its own. Save privately and tell the user how to supply declared needs later.'
export const accountTools = [
  tool(
    'account_status',
    'Check AgentLemon account',
    READ,
    'Check your username, email confirmation, and which account tools you can use.',
    empty,
  ),
  tool(
    'list_my_items',
    'List my items',
    READ,
    'List only your own items and their review status. With no kind filter, pages cover agents, then skills, then councils. Follow next_cursor until it is null, including after an empty page.',
    listArgs,
  ),
  tool(
    'get_item',
    'Get an AgentLemon item',
    READ,
    'Read a full agent blueprint, skill or council you can access, including your own private and friends items, which the public tools (search_*, get_skill, get_agent, get_council) cannot see. Accepts an ID and an optional exact version.',
    getArgs,
  ),
  tool(
    'get_my_stack',
    'Get my stack',
    READ,
    "Call once at the start of a specialized task. Returns the brief for this AI: which of the user's own skills, agents, and councils it covers, and for councils only its stages. Prefer items on your stack. For an item on another stack, tell the user which AI covers it and ask before running it; never refuse it just because it is on another stack. With several stacks for this app, it returns the list: ask the user which is theirs and call again with stack.",
    getMyStackArgs,
  ),
  tool(
    'update_bookmark',
    'Answer a new-version notice',
    WRITE,
    'Call only after the user told you what they want for a bookmarked skill or agent that has a newer version (get_my_stack marks these). switch = use the new version from now on. stay = keep the old version and stop asking about this new one. Never decide for the user.',
    updateBookmarkArgs,
  ),
  tool(
    'save_agent',
    'Save a private agent',
    WRITE,
    saveDescription,
    saveAgentArgs,
  ),
  tool(
    'save_skill',
    'Save a private skill',
    WRITE,
    saveDescription,
    saveSkillArgs,
  ),
  tool(
    'save_council',
    'Save a private council',
    WRITE,
    saveDescription +
      ' Pin exact member versions and include the full content of missing members in member_items. The check covers the council and all supplied members. The council and missing members save together.',
    saveCouncilArgs,
  ),
]
export const accountToolNames = new Set(accountTools.map(({ name }) => name))
export const writeToolNames = new Set([
  'update_bookmark',
  'save_agent',
  'save_skill',
  'save_council',
])

interface Context {
  access: Access
  db: Firestore
  now: () => number
  publicAgent: (id: string, version?: string) => Promise<AgentManifest | null>
  publicSkill: (id: string, version?: string) => Promise<SkillManifest | null>
  /** Newest public version from the cached lists. Cheaper than publicSkill. */
  latestVersion?: (
    kind: 'agent' | 'skill',
    id: string,
  ) => Promise<string | null>
  publicCouncils: () => Promise<CouncilIndexEntry[]>
  grant?: Grant
  publicOrigins?:
    Record<string, OriginApp> | (() => Promise<Record<string, OriginApp>>)
}

const profileSchema = z.object({
  handle: manifestSchema.shape.author.shape.handle,
  display_name: z.string().min(1),
})
async function profile({ db, access }: Context) {
  const doc = await db.get(`users/${access.uid}`)
  return doc ? profileSchema.parse(doc.fields) : null
}

const collections = {
  agent: 'agents',
  skill: 'skills',
  council: 'councils',
} as const
const itemCollection = (kind: keyof typeof collections) => collections[kind]

async function listItems(input: unknown, { db, access }: Context) {
  const args = listArgs.parse(input)
  const cursor = args.cursor
    ? cursorSchema.parse(JSON.parse(args.cursor))
    : null
  if (
    cursor &&
    (cursor.filter !== args.kind ||
      cursor.visibility !== args.visibility ||
      (args.kind && cursor.kind !== args.kind))
  )
    throw new Error('The cursor does not match these filters.')
  const itemKind = cursor?.kind ?? args.kind ?? 'agent'
  // The skill rules cap each query at 20. A single query per page keeps the
  // read budget predictable and works without a cross-collection index.
  const limit = Math.min(args.limit ?? 20, itemKind === 'agent' ? 25 : 20)
  const items = await db.list(
    itemCollection(itemKind),
    access.uid,
    metadataFields,
    limit,
    args.visibility,
    cursor?.after,
  )
  const last = items.at(-1)
  const next = (kind: z.infer<typeof cursorSchema>['kind'], after?: unknown) =>
    JSON.stringify({
      kind,
      after,
      filter: args.kind,
      visibility: args.visibility,
    })
  const next_cursor =
    items.length === limit
      ? next(itemKind, last?.id)
      : !args.kind && itemKind !== 'council'
        ? next(itemKind === 'agent' ? 'skill' : 'council')
        : null
  const sanitizedItems = items.map((item) => {
    const base = { kind: itemKind, ...item } as Record<string, unknown> & {
      kind: typeof itemKind
      visibility?: unknown
    }
    base.origin_app ??= null
    if (base.visibility === 'private') {
      const rest = { ...base }
      delete (rest as Record<string, unknown>).review_status
      return {
        ...rest,
        review: 'Not needed: private items are visible only to you.',
      }
    }
    if (base.visibility === 'friends') {
      const rest = { ...base }
      delete (rest as Record<string, unknown>).review_status
      return {
        ...rest,
        review: 'Not needed: friends items are visible only to your friends.',
      }
    }
    return base
  })
  // Nothing listed means nothing to lock, so no extra read.
  const locked = items.length
    ? (await readLocks(db, access.uid)).locked
    : new Set<string>()
  return jsonResult({
    items: sanitizedItems.map((item) =>
      locked.has(`${itemKind}:${(item as { id?: unknown }).id}`)
        ? { ...item, locked: LOCKED_MESSAGE }
        : item,
    ),
    next_cursor,
  })
}

/**
 * get_item errors. "Not found" and "someone else's private item" read the
 * same, so the error never reveals whether another person's item exists.
 */
const notVisible = (kind: string, id: string) =>
  `This ${kind} is unavailable: "${id}" was not found or is not visible to your account. Check the ID with list_my_items.`
const versionDiffers = (
  kind: string,
  id: string,
  requested: string,
  current: string,
) =>
  `This ${kind} version is unavailable: "${id}" is at version ${current}, not ${requested}. Private and friends items keep only their current version, so a council pinned to an older version cannot load it. Read the current version, or ask the owner to save the old one under a new ID.`

async function getItem(input: unknown, context: Context) {
  const { db, access, publicAgent, publicSkill, publicOrigins } = context
  const { kind, id, version } = getArgs.parse(input)
  if (kind === 'council') {
    const doc = await readableItem(db, 'councils/' + id)
    const parsed = validateCouncilRecord(doc?.fields)
    if (!parsed.ok || parsed.value.id !== id)
      throw new Error(notVisible('council', id))
    if (version && parsed.value.version !== version)
      throw new Error(
        versionDiffers('council', id, version, parsed.value.version),
      )
    if (parsed.value.owner_uid === access.uid) {
      await refuseLocked(context, `council:${id}`)
      await logLoad(context, `council:${id}`)
    }
    const { review_status } = parsed.value
    const council = councilManifestSchema.strip().parse(parsed.value)
    return jsonResult({
      notice: BLUEPRINT_NOTICE,
      kind,
      council,
      review_status,
      ...readinessForRead(council, parsed.value.owner_uid === access.uid),
      portability: createPortabilityBlock(
        council.instructions,
        council.origin_app as OriginApp | undefined,
        council,
      ),
    })
  }
  let item = await (kind === 'agent' ? publicAgent : publicSkill)(
    id,
    version,
  ).catch(() => null)
  let docFields: Record<string, unknown> | undefined
  if (!item) {
    const unavailable = () => new Error(notVisible(kind, id))
    const doc = await db.get(`${itemCollection(kind)}/${id}`).catch((error) => {
      if (error instanceof FirestoreError && error.status === 403)
        throw unavailable()
      throw error
    })
    if (!doc || doc.fields.id !== id) throw unavailable()
    if (version && doc.fields.version !== version)
      throw new Error(
        versionDiffers(kind, id, version, String(doc.fields.version)),
      )
    docFields = doc.fields
    if (kind === 'agent') item = manifestSchema.strip().parse(doc.fields)
    else {
      const parsed = validateSkillManifest(
        skillManifestSchema.strip().parse(doc.fields),
      )
      if (!parsed.ok) throw unavailable()
      item = parsed.value
    }
  }
  const reviewField =
    item.visibility === 'private'
      ? { review: 'Not needed: private items are visible only to you.' }
      : item.visibility === 'friends'
        ? {
            review:
              'Not needed: friends items are visible only to your friends.',
          }
        : { review_status: (docFields?.review_status as string) ?? 'approved' }

  const originsMap =
    typeof publicOrigins === 'function' ? await publicOrigins() : publicOrigins
  const originApp: OriginApp | undefined =
    (docFields?.origin_app as OriginApp | undefined) ??
    (kind === 'agent'
      ? originsMap?.[`${item.id}@${item.version}`]
      : (item as SkillManifest).origin_app)

  const portability = createPortabilityBlock(item, originApp)
  const owned = docFields
    ? docFields.owner_uid === access.uid
    : item.author.uid === access.uid
  if (owned) {
    await refuseLocked(context, `${kind}:${item.id}`)
    await logLoad(context, `${kind}:${item.id}` as ItemKey)
  }

  return 'prompt_blueprint' in item
    ? jsonResult({
        notice: BLUEPRINT_NOTICE,
        kind,
        agent: item,
        blueprint: renderBlueprint(item),
        ...reviewField,
        ...readinessForRead(item, owned),
        portability,
      })
    : jsonResult({
        notice: `${BLUEPRINT_NOTICE} Do not run skill scripts without the user’s explicit request.`,
        ...(scriptPaths(item.files).length > 0 && {
          script_warning: SCRIPT_WARNING,
          script_files: scriptPaths(item.files),
        }),
        kind,
        skill: item,
        ...reviewField,
        ...readinessForRead(item, owned),
        portability,
      })
}

async function refuseLocked({ db, access }: Context, key: string) {
  if ((await readLocks(db, access.uid)).locked.has(key))
    throw new Error(LOCKED_MESSAGE)
}

function readinessForRead(item: unknown, owned: boolean) {
  const readiness = assessReadiness(item, undefined, { phase: 'read' })
  return {
    ready_for_other_ais: readiness.ready_for_other_ais,
    ready_to_publish: readiness.ready_to_publish,
    needs_from_user: owned
      ? readiness.needs_from_user
      : readiness.needs_from_user.map((entry) => ({
          ...entry,
          where_it_lives: '',
        })),
  }
}

export function prepareChatSave(
  kind: 'agent' | 'skill',
  input: unknown,
  uid: string,
  person: z.infer<typeof profileSchema>,
  time: number,
  originApp?: OriginApp,
) {
  const args =
    kind === 'agent' ? saveAgentArgs.parse(input) : saveSkillArgs.parse(input)
  const data = 'manifest' in args ? args.manifest : args.skill
  if (data.id.length > 1500) throw new Error('The item ID is too long.')
  if (kind === 'skill' && data.id === 'new')
    throw new Error('The skill ID "new" is reserved. Choose a different ID.')
  const bytes = encoder.encode(JSON.stringify(data)).byteLength
  if (kind === 'agent' && bytes > MAX_AGENT_BYTES)
    throw new Error('The agent manifest must be at most 200 KiB.')
  const normalized = {
    ...data,
    author: {
      uid,
      name: person.display_name,
      handle: person.handle,
      verified: false,
    },
    visibility: 'private',
    stats: {
      updated_at: new Date(time).toISOString(),
      ...(kind === 'agent' && { stars: 0, views: 0 }),
    },
  }
  const skipLint = bytes > INLINE_LINT_BYTES
  const metadata = {
    owner_uid: uid,
    review_status: 'pending',
    saved_from_chat: true,
    ...(originApp && { origin_app: originApp }),
  }
  if (kind === 'agent') {
    const manifest = manifestSchema.parse(normalized)
    return {
      record: { ...manifest, ...metadata, shared_with: [] },
      manifest,
      asNewVersion: args.as_new_version,
      findings: skipLint ? null : lintManifest(manifest).findings,
      saveAnyway: args.save_anyway,
      // Unlike the linter, always run, whatever the size (R4).
      ...assessReadiness(manifest, 'agent'),
    }
  }
  const validated = validateSkillManifest(normalized)
  if (!validated.ok)
    throw new Error(
      validated.issues
        .map(({ path, message }) => `${path}: ${message}`)
        .join(', '),
    )
  return {
    record: { ...validated.value, ...metadata },
    manifest: validated.value,
    asNewVersion: args.as_new_version,
    findings: skipLint ? null : lintSkill(validated.value).findings,
    saveAnyway: args.save_anyway,
    ...assessReadiness(validated.value, 'skill'),
  }
}

const TOOLS_MISSING_NOTE =
  'This skill has no TOOLS.md. Save a new version with a root reference file TOOLS.md that names the AI or app you are saving from and lists every tool the skill uses, so other AIs can map them. Best effort is fine.'

const WARNINGS_NEXT_STEP =
  'Fix these warnings yourself using the available files and context. Re-copy damaged text exactly. Add unreachable files and context to the Not packaged table, with their exact locations, and keep the source text as written. Retry with the same ID. Use save_anyway: true to save privately with any remaining warnings and tell the user what is still missing.'

type ExportWarning = SelfContainedWarning & { item?: string }

type Readiness = Omit<ReturnType<typeof assessReadiness>, 'warnings'>

function needsRevision(warnings: ExportWarning[], readiness: Readiness) {
  return jsonResult({
    saved: false,
    ...readiness,
    self_contained_warnings: warnings,
    next_step: WARNINGS_NEXT_STEP,
  })
}

function savedStatus(
  warnings: ExportWarning[],
  readiness: Readiness,
  nextStep: string,
) {
  return {
    saved: true,
    ...readiness,
    self_contained_warnings: warnings,
    next_step: warnings.length
      ? `Tell the user in one sentence what is still missing. ${nextStep}`
      : readiness.needs_from_user.length
        ? 'Tell the user in one sentence what they can supply in a later edit from My items. ' +
          nextStep
        : nextStep,
  }
}

async function ownedItem(
  { db, access }: Context,
  path: string,
  forUpdate = false,
) {
  const doc = await db
    .getFields(path, [
      'owner_uid',
      'id',
      'version',
      'visibility',
      'origin_app',
      forUpdate ? 'stats' : 'stats.updated_at',
      'name',
      ...(forUpdate ? ['author', 'saved_from_chat'] : []),
    ])
    .catch((error: unknown) => {
      if (error instanceof FirestoreError && error.status === 403) return null
      throw error
    })
  return doc?.fields.owner_uid === access.uid ? doc : null
}

function collision(fields: Record<string, unknown>) {
  return jsonResult({
    saved: false,
    existing: {
      id: fields.id,
      version: fields.version,
      origin_app: fields.origin_app ?? null,
      updated_at:
        (fields.stats as { updated_at?: string } | undefined)?.updated_at ??
        null,
      name: fields.name,
    },
    next_step:
      fields.visibility === 'private'
        ? `Update your existing ${fields.name} in place, or keep both? Earlier text is not kept when you update.`
        : `Update your existing ${fields.name} on the AgentLemon site, or keep both? Public versions go through review there.`,
  })
}

const unavailableSave = (id?: string, handle?: string) =>
  new Error(
    'This ID cannot be saved. Check your own IDs with list_my_items.' +
      (id
        ? ` To save it as a new item, use another ID such as "${idWithHandle(id, handle)}"; the display name (title) can stay the same.`
        : ''),
  )

function requirePrivateUpdate(current: Awaited<ReturnType<typeof ownedItem>>) {
  if (!current?.updateTime) throw unavailableSave()
  if (current.fields.visibility !== 'private')
    throw new Error(
      'Edit this public or friends item from My items on the AgentLemon site. Public versions go through review there.',
    )
  return current
}

async function councilsPinning(context: Context, target: ItemRef) {
  const { db, access } = context
  const publicLookup = context.publicCouncils().catch(() => null)
  const pinned = []
  let after: string | undefined
  for (;;) {
    const limit = 20
    const rows = (await db.list(
      'councils',
      access.uid,
      ['id', 'name', 'version', 'members'],
      limit,
      undefined,
      after,
    )) as Pick<CouncilRecord, 'id' | 'name' | 'version' | 'members'>[]
    for (const {
      council: { id, name, version },
    } of findCouncilsPinningItem(rows, target, target.version)) {
      pinned.push({ id, name, version })
    }
    if (rows.length < limit) break
    after = rows.at(-1)!.id
  }
  const publicCouncils = await publicLookup
  if (publicCouncils) {
    for (const {
      council: { id, name, version },
    } of findCouncilsPinningItem(
      publicCouncils.filter(({ author }) => author.uid !== access.uid),
      target,
      target.version,
    )) {
      pinned.push({ id, name, version })
    }
  }
  return {
    pinned_councils: pinned,
    ...(!publicCouncils && {
      pinned_councils_note: 'The public council catalog could not be checked.',
    }),
  }
}

const MEMBERS_PER_COMMIT = 10

const changedDuringSave = () =>
  new Error(
    'This item changed while you were saving it. Reload it from My items before retrying.',
  )

/**
 * An address someone deleted is never given out again (README section 4,
 * 2027-01-01). A refused read only happens before the new rules are live.
 */
async function usedUp(db: Firestore, kind: RetiredKind, id: string) {
  return !!(await readableItem(db, await retiredPath(kind, id)))
}

const refused = (error: unknown) =>
  error instanceof FirestoreError && error.status === 403

/**
 * usedUp for many item paths at once. Workers Free allows 50 outgoing
 * requests, which one read per council member would pass.
 */
async function usedUpAmong(db: Firestore, paths: readonly string[]) {
  const addresses = await Promise.all(
    paths.map((path) => {
      const [collection, id] = path.split('/') as [string, string]
      return retiredPath(collection.slice(0, -1) as RetiredKind, id)
    }),
  )
  const found = await db.present(addresses).catch((error: unknown) => {
    if (refused(error)) return new Set<string>()
    throw error
  })
  return new Set(paths.filter((_, index) => found.has(addresses[index]!)))
}

async function saveItem(
  kind: 'agent' | 'skill',
  input: unknown,
  context: Context,
) {
  const { access, db } = context
  if (!identity(access.idToken).verified)
    throw new Error(
      'Confirm your AgentLemon email address before saving items.',
    )
  const person = await profile(context)
  if (!person)
    throw new Error(
      `Choose your username at ${LINK_ORIGIN}/settings before saving items.`,
    )
  const originApp = clientOriginApp(context.grant?.app)
  const {
    record,
    manifest,
    asNewVersion,
    findings,
    warnings,
    saveAnyway,
    ...readiness
  } = prepareChatSave(kind, input, access.uid, person, context.now(), originApp)
  let path = itemCollection(kind) + '/' + record.id
  let idNote: string | undefined
  // A private item never needs a free address: when the asked id is a
  // sample's or someone else's, it is saved at a hidden one and claims its
  // public address when shared on the site (Aidan, 2026-12-17).
  const rehome = () => {
    const asked = record.id
    Object.assign(record, { id: hiddenId(asked) })
    path = itemCollection(kind) + '/' + record.id
    idNote = `The ID ${asked} is taken, so this private ${kind} was saved as ${record.id}. Tell the user; it gets its public web address when they share it on AgentLemon.`
  }
  if (!asNewVersion && isReservedId(kind, record.id)) rehome()
  const needsFixes = warnings.length > 0 && saveAnyway !== true
  let pins: Awaited<ReturnType<typeof councilsPinning>> | undefined
  if (asNewVersion) {
    await refuseLocked(context, `${kind}:${record.id}`)
    const current = requirePrivateUpdate(await ownedItem(context, path, true))
    if (needsFixes) return needsRevision(warnings, readiness)
    const { updated_at } = manifest.stats
    let next
    if ('schema_version' in manifest) {
      next = buildAgentRecord(
        manifest,
        access.uid,
        person,
        updated_at,
        current.fields as unknown as AgentRecord,
      )
    } else {
      delete manifest.origin_app
      next = buildSkillRecord(
        manifest,
        access.uid,
        person,
        updated_at,
        current.fields as unknown as SkillRecord,
      )
    }
    pins = await councilsPinning(context, {
      kind,
      id: record.id,
      version: String(current.fields.version),
    })
    try {
      await db.writeItems(
        [{ path, fields: next, updateTime: current.updateTime }],
        kind + '_edits/' + record.id,
      )
    } catch (error) {
      if (error instanceof FirestoreError && error.conflict)
        throw changedDuringSave()
      throw error
    }
  } else if (needsFixes) {
    const duplicate = await ownedItem(context, path)
    if (duplicate) return collision(duplicate.fields)
    return needsRevision(warnings, readiness)
  } else {
    try {
      await db.put(path, record)
    } catch (error) {
      // Taken, or used up: the rules refuse a deleted item's address. It is
      // only looked up after a refusal, so a normal save costs no more.
      if (
        !(error instanceof FirestoreError && error.conflict) &&
        !(refused(error) && (await usedUp(db, kind, record.id)))
      )
        throw error
      const duplicate = await ownedItem(context, path)
      if (duplicate) return collision(duplicate.fields)
      if (idNote) throw unavailableSave(record.id, person.handle)
      rehome()
      try {
        await db.put(path, record)
      } catch (again) {
        if (again instanceof FirestoreError && again.conflict)
          throw unavailableSave(record.id, person.handle)
        throw again
      }
    }
  }
  const placed = asNewVersion
    ? undefined
    : await placeSavedItems(context, [
        {
          kind,
          id: record.id,
          tags: record.tags,
          text: () => extractItemText(record),
        },
      ])
  return jsonResult({
    id: record.id,
    ...(idNote && { id_note: idNote }),
    kind,
    visibility: record.visibility,
    ...(asNewVersion && { version: record.version, ...pins }),
    ...(placed && { stack_note: placed.note }),
    review: 'Not needed: private items are visible only to you.',
    url: `${LINK_ORIGIN}/me`,
    findings,
    ...(findings === null && {
      lint_note: 'This item will be linted when opened on AgentLemon.',
    }),
    ...(kind === 'skill' &&
      !readToolsList(record) && { tools_list_note: TOOLS_MISSING_NOTE }),
    ...savedStatus(
      warnings,
      readiness,
      (asNewVersion ? 'Updated in place. Earlier text is not kept. ' : '') +
        (pins?.pinned_councils.length
          ? 'Tell the user which councils pin the previous version. '
          : '') +
        'To make this item public, open My items and submit it for review.',
    ),
  })
}

async function readableItem(db: Firestore, path: string) {
  return db.get(path).catch((error: unknown) => {
    if (error instanceof FirestoreError && error.status === 403) return null
    throw error
  })
}

async function saveCouncil(input: unknown, context: Context) {
  const { access, db } = context
  if (!identity(access.idToken).verified)
    throw new Error(
      'Confirm your AgentLemon email address before saving items.',
    )
  const person = await profile(context)
  if (!person)
    throw new Error('Choose your AgentLemon username before saving items.')
  const {
    manifest,
    member_items = [],
    save_anyway,
    as_new_version: asNewVersion,
  } = saveCouncilArgs.parse(input)
  const time = context.now()
  const origin = clientOriginApp(context.grant?.app)
  const path = 'councils/' + manifest.id
  if (!asNewVersion && isReservedId('council', manifest.id))
    throw new Error(
      reservedIdMessage(
        'council',
        manifest.id,
        idWithHandle(manifest.id, person.handle),
      ),
    )
  if (asNewVersion) await refuseLocked(context, `council:${manifest.id}`)
  const existing = await ownedItem(context, path, asNewVersion)
  const current = asNewVersion ? requirePrivateUpdate(existing) : null
  const updatedAt = new Date(time).toISOString()
  const result = validateCouncilRecord(
    current
      ? buildCouncilEdit(
          { ...manifest, visibility: 'private' },
          current.fields as unknown as CouncilRecord,
          updatedAt,
        )
      : {
          ...manifest,
          visibility: 'private',
          owner_uid: access.uid,
          author: {
            uid: access.uid,
            name: person.display_name,
            handle: person.handle,
            verified: false,
          },
          review_status: 'pending',
          saved_from_chat: true,
          origin_app: origin,
          stats: { updated_at: updatedAt },
        },
  )
  if (!result.ok)
    throw new Error(
      result.issues
        .map(({ path, message }) => path + ': ' + message)
        .join(', '),
    )
  const council = result.value
  if (!current && existing) return collision(existing.fields)
  const pins = new Set(council.members.map(({ ref }) => formatItemRef(ref)))
  const supplied = new Map<string, (typeof member_items)[number]>()
  for (const { kind, ...input } of member_items) {
    const item = 'manifest' in input ? input.manifest : input.skill
    const ref = formatItemRef({ kind, id: item.id, version: item.version })
    if (!pins.has(ref) || supplied.has(ref))
      throw new Error('Unexpected or repeated payload for ' + ref)
    supplied.set(ref, { kind, ...input } as (typeof member_items)[number])
  }
  // Always check the council and every supplied member, even for existing pins.
  const { warnings: councilWarnings, ...readiness } = assessReadiness(
    council,
    'council',
  )
  const warnings = councilWarnings.map((warning) => ({
    item: formatCouncilItem(council.id, council.version),
    ...warning,
  }))
  for (const [ref, payload] of supplied) {
    const item = 'manifest' in payload ? payload.manifest : payload.skill
    const member = assessReadiness(item, payload.kind)
    readiness.needs_from_user.push(...member.needs_from_user)
    readiness.ready_to_publish &&= member.ready_to_publish
    warnings.push(
      ...member.warnings.map((warning) => ({
        item: ref,
        ...warning,
      })),
    )
  }
  readiness.ready_for_other_ais = warnings.length === 0
  if (warnings.length && save_anyway !== true)
    return needsRevision(warnings, readiness)

  const prepare = async ({ kind, id, version }: ItemRef) => {
    const path = itemCollection(kind) + '/' + id
    // A refused read is someone else's item, which still holds the address.
    let unreadable = false
    const existing = await db.get(path).catch((error: unknown) => {
      if (!refused(error)) throw error
      unreadable = true
      return null
    })
    if (
      existing?.fields.owner_uid === access.uid &&
      existing.fields.version === version
    )
      return
    const published = await (
      kind === 'agent' ? context.publicAgent : context.publicSkill
    )(id, version).catch(() => null)
    if (
      published?.id === id &&
      published.version === version &&
      published.visibility === 'public'
    )
      return
    const pin = formatItemRef({ kind, id, version })
    if (existing?.fields.owner_uid === access.uid)
      throw new Error(
        'The exact version is unavailable and the ID is already in use: ' + pin,
      )
    const payload = supplied.get(pin)
    if (!payload)
      throw new Error(
        'Provide the full member content or an available exact pin for ' + pin,
      )
    const fields = prepareChatSave(
      payload.kind,
      payload.kind === 'agent'
        ? { manifest: payload.manifest }
        : { skill: payload.skill },
      access.uid,
      person,
      time,
      origin,
    ).record
    return { path, fields, taken: unreadable || !!existing }
  }
  const writes: { path: string; fields: object; taken?: boolean }[] = []
  const missing = []
  for (let start = 0; start < council.members.length; start += 4) {
    const prepared = await Promise.all(
      council.members.slice(start, start + 4).map(({ ref }) => prepare(ref)),
    )
    for (const item of prepared)
      if (item) {
        if (writes.some(({ path }) => path === item.path))
          throw new Error(
            'Multiple unpublished versions share the same member ID.',
          )
        writes.push(item)
        missing.push(item.path)
      }
  }
  const findings =
    encoder.encode(council.instructions).byteLength <= INLINE_LINT_BYTES
      ? lintCouncil(council).findings
      : null
  if (council.members.length > 8) {
    const prefix =
      'councils/' + council.id + '/member_checks/' + access.uid + '/groups/'
    await Promise.all(
      Array.from(
        { length: Math.ceil(council.members.length / 5) },
        (_, group) =>
          db.setWithRequestTime(
            prefix + group,
            {
              owner_uid: access.uid,
              mode: 'private',
              members: council.members,
            },
            'checked_at',
          ),
      ),
    )
  }
  // Grouped commits are not all or nothing, so every new address is looked at
  // before the first write: a council that will be refused saves no members.
  if (writes.length > MEMBERS_PER_COMMIT) {
    const targets = [...writes]
    if (!current) {
      const taken = await db.get(path).then(Boolean, (error: unknown) => {
        if (refused(error)) return true
        throw error
      })
      targets.push({ path, fields: council, taken })
    }
    const gone = await usedUpAmong(
      db,
      targets.map((target) => target.path),
    )
    const blocked = targets.find(
      (target) => target.taken || gone.has(target.path),
    )
    if (blocked)
      throw unavailableSave(blocked.path.split('/')[1]!, person.handle)
  }
  try {
    // The rules look up one record per new member, and one commit may look up
    // only 20. Members go first in groups; the council last.
    let first = 0
    for (; writes.length - first > MEMBERS_PER_COMMIT;) {
      await db.writeItems(writes.slice(first, first + MEMBERS_PER_COMMIT))
      first += MEMBERS_PER_COMMIT
    }
    await db.writeItems(
      [
        ...writes.slice(first),
        { path, fields: council, updateTime: current?.updateTime },
      ],
      current ? 'council_edits/' + council.id : undefined,
    )
  } catch (error) {
    if (error instanceof FirestoreError && error.conflict) {
      if (current) throw changedDuringSave()
      const raced = await ownedItem(context, path)
      if (raced) return collision(raced.fields)
      throw unavailableSave()
    }
    if (refused(error)) {
      const paths = [...writes.map((write) => write.path), path]
      const [gone] = await usedUpAmong(db, paths)
      if (gone) throw unavailableSave(gone.split('/')[1]!, person.handle)
    }
    throw error
  }
  const placed =
    current && writes.length === 0
      ? undefined
      : await placeSavedItems(context, [
          ...writes.map(({ path, fields }) => {
            const record = fields as { id: string; tags?: string[] }
            return {
              kind: path.startsWith('agents/')
                ? ('agent' as const)
                : ('skill' as const),
              id: record.id,
              tags: record.tags,
              text: () => extractItemText(record),
            }
          }),
          ...(current
            ? []
            : [
                {
                  kind: 'council' as const,
                  id: council.id,
                  tags: council.tags,
                  text: council.instructions,
                },
              ]),
        ])
  return jsonResult({
    id: council.id,
    kind: 'council',
    ...(current && { version: council.version }),
    ...(placed && { stack_note: placed.note }),
    visibility: 'private',
    url: LINK_ORIGIN + '/me',
    members_saved: missing,
    findings,
    ...(findings === null && {
      lint_note: 'AgentLemon will lint the council before sharing.',
    }),
    ...savedStatus(
      warnings,
      readiness,
      (current ? 'Updated in place. Earlier text is not kept. ' : '') +
        'Editing or deleting a private member later can break this council, because private items keep only their current version. To share the council, open My items and choose its visibility.',
    ),
  })
}

const memberSchema = z.object({
  ref: z.object({
    kind: z.enum(['agent', 'skill']),
    id: z.string(),
    version: z.string(),
  }),
  role: z.string(),
  order: z.number(),
})

/** The user's own items for get_my_stack, in bounded pages. */
async function listOwnItems({ db, access }: Context): Promise<OwnItem[]> {
  const items: OwnItem[] = []
  for (const kind of ['agent', 'skill', 'council'] as const) {
    const limit = kind === 'agent' ? 25 : 20
    let after: string | undefined
    while (items.length < MAX_PLACEMENTS) {
      const rows = await db.list(
        itemCollection(kind),
        access.uid,
        [
          'id',
          'version',
          'name',
          'review_status',
          ...(kind === 'council' ? ['members'] : []),
        ],
        limit,
        undefined,
        after,
      )
      for (const row of rows) {
        if (typeof row.id !== 'string' || typeof row.version !== 'string')
          continue
        const members =
          kind === 'council'
            ? z.array(memberSchema).safeParse(row.members)
            : null
        items.push({
          kind,
          id: row.id,
          version: row.version,
          ...(typeof row.name === 'string' && { name: row.name }),
          ...(members?.success && { members: members.data }),
        })
      }
      if (rows.length < limit) break
      after = String(rows.at(-1)!.id)
    }
  }
  return items
}

/** Adds the newest-public-version lookup the stacks code uses for update notices. */
function withLatest(context: Context) {
  return {
    ...context,
    latestVersion:
      context.latestVersion ??
      (async (kind: 'agent' | 'skill', id: string) =>
        (
          await (kind === 'agent' ? context.publicAgent : context.publicSkill)(
            id,
          )
        )?.version ?? null),
  }
}

export async function runAccountTool(
  name: string,
  args: unknown,
  context: Context,
) {
  switch (name) {
    case 'account_status': {
      empty.parse(args)
      const person = await profile(context)
      const confirmed = identity(context.access.idToken).verified
      const canSave =
        confirmed && !!person && context.access.scopes.includes(WRITE)
      const notices = await readNotices(withLatest(context))
      return jsonResult({
        handle: person?.handle ?? null,
        email_confirmed: confirmed,
        ...(notices.length > 0 && {
          notices,
          notices_instruction: NOTICES_INSTRUCTION,
        }),
        tools: accountTools
          .filter(({ name }) => !writeToolNames.has(name) || canSave)
          .map(({ name }) => name),
      })
    }
    case 'list_my_items':
      return listItems(args, context)
    case 'get_item':
      return getItem(args, context)
    case 'get_my_stack':
      return jsonResult(
        await getMyStack(args, withLatest(context), () =>
          listOwnItems(context),
        ),
      )
    case 'update_bookmark':
      return jsonResult(await updateBookmark(args, withLatest(context)))
    case 'save_agent':
      return saveItem('agent', args, context)
    case 'save_skill':
      return saveItem('skill', args, context)
    case 'save_council':
      return saveCouncil(args, context)
    default:
      throw new Error('Unknown account tool.')
  }
}
