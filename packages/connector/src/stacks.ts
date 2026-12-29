/**
 * Stacks on the connector (ST-4, docs/STACKS.md section 7): auto-route new
 * saves, log activity, and answer get_my_stack. Every read and write uses the
 * user's own Firebase token, so the security rules decide. Nothing here may
 * fail a tool call: a stacks problem only adds a note.
 *
 * Users who have not set up stacks pay one extra read per save or own-item
 * load, and nothing is logged for them.
 */
import { z } from 'zod'
import {
  APP_LABELS,
  appendActivity,
  buildStackBrief,
  councilParts,
  itemsOn,
  markStackRead,
  placeNewItem,
  stackAppFromHost,
  readStackActivity,
  readStacksDoc,
  type StackCouncilMember,
  type StackItem,
} from '../../../src/lib/stacks'
import { compareVersions } from '../../../src/lib/semver'
import { SITE_ORIGIN } from '../../../src/services/connectorConfig'
import { STACKS_SCHEMA_VERSION } from '../../../src/types/stack'
import type {
  ActivityEvent,
  ItemKey,
  Stack,
  StackActivityDoc,
  StackApp,
  StacksDoc,
} from '../../../src/types/stack'
import type { Firestore } from './firebase'
import { readLocks } from './locked'
import { FirestoreError, fieldPath } from './firebase'

export interface StacksContext {
  db: Firestore
  access: { uid: string }
  now: () => number
  grant?: { app: string }
  /** The newest public version of an item, or null. Left out: no update notices. */
  latestVersion?: (
    kind: 'agent' | 'skill',
    id: string,
  ) => Promise<string | null>
}

interface Loaded {
  doc: StacksDoc
  updateTime: string
  activity: StackActivityDoc | null
  activityTime: string | null
}

const stacksPath = (uid: string) => `users/${uid}/private/stacks`
const activityPath = (uid: string) => `users/${uid}/private/stack_activity`

export function clientApp(context: Pick<StacksContext, 'grant'>): StackApp {
  return stackAppFromHost(context.grant?.app)
}

/**
 * The stacks doc and its activity log, or null when stacks are not set up.
 * With `keys`, only the stacks, the rules, and those placements are read (a
 * field mask), so a save never moves 600 placements through the Worker.
 */
async function load(
  context: StacksContext,
  keys?: readonly ItemKey[],
  withActivity = true,
): Promise<Loaded | null> {
  const { db, access } = context
  const stacks = keys
    ? await db.getFields(stacksPath(access.uid), [
        'stacks_schema_version',
        'stacks',
        'rules',
        'updated_at',
        ...keys.map((key) => fieldPath('placements', key)),
      ])
    : await db.get(stacksPath(access.uid))
  if (!stacks) return null
  const doc = readStacksDoc({
    ...stacks.fields,
    placements: stacks.fields.placements ?? {},
  })
  if (!doc) throw new Error('Your stacks could not be read.')
  const log = withActivity ? await db.get(activityPath(access.uid)) : null
  return {
    doc,
    updateTime: stacks.updateTime,
    // A damaged log is replaced rather than blocking the write.
    activity: log ? readStackActivity(log.fields) : null,
    activityTime: log?.updateTime ?? null,
  }
}

/** Which parts of the stacks doc a change writes. */
interface StacksWrite {
  doc: StacksDoc
  placements?: readonly ItemKey[]
  stacks?: boolean
}

/**
 * Read, change, and write the stacks doc and the log in one commit, retrying
 * once on a conflict. `change` returns the parts of the doc to write (or null
 * to leave it) and the events to log. Only those fields are sent.
 */
async function update(
  context: StacksContext,
  change: (loaded: Loaded) => {
    write: StacksWrite | null
    events: Omit<ActivityEvent, 'at'>[]
  },
  options: {
    loaded?: Loaded | null
    keys?: readonly ItemKey[]
    /**
     * Append events on the server without reading the log (saves and
     * loads). A full rewrite (get_my_stack, the site) trims it to 300.
     */
    appendOnly?: boolean
  } = {},
): Promise<{ written: boolean; loaded: Loaded | null }> {
  const { db, access } = context
  for (let attempt = 0; attempt < 2; attempt++) {
    const current =
      attempt === 0 && options.loaded
        ? options.loaded
        : await load(context, options.keys, !options.appendOnly)
    if (!current) return { written: false, loaded: null }
    const { write, events } = change(current)
    const at = new Date(context.now()).toISOString()
    const stamped = events.map((event) => ({ ...event, at }))
    let activity = current.activity
    if (!options.appendOnly)
      for (const event of stamped) activity = appendActivity(activity, event)
    const writes = []
    if (write) {
      const keys = write.placements ?? []
      writes.push({
        path: stacksPath(access.uid),
        fields: {
          ...(keys.length && {
            placements: Object.fromEntries(
              keys.map((key) => [key, write.doc.placements[key]]),
            ),
          }),
          ...(write.stacks && { stacks: write.doc.stacks }),
          updated_at: write.doc.updated_at,
        },
        updateTime: current.updateTime,
        mask: [
          ...keys.map((key) => fieldPath('placements', key)),
          ...(write.stacks ? ['stacks'] : []),
          'updated_at',
        ],
      })
    }
    if (stamped.length && options.appendOnly)
      writes.push({
        path: activityPath(access.uid),
        fields: {
          stacks_schema_version: STACKS_SCHEMA_VERSION,
          updated_at: at,
        },
        updateTime: undefined,
        mask: ['stacks_schema_version', 'updated_at'],
        append: {
          field: 'events',
          values: stamped.map((event) => appendActivity(null, event).events[0]),
        },
      })
    else if (stamped.length && activity)
      writes.push({
        path: activityPath(access.uid),
        fields: activity,
        updateTime: current.activityTime,
      })
    if (!writes.length) return { written: true, loaded: current }
    try {
      await db.commit(writes)
      return { written: true, loaded: current }
    } catch (error) {
      const conflict = error instanceof FirestoreError && error.conflict
      // The log append can be refused on its own (the rules cap the stored
      // log at 400 events until a full rewrite trims it). The log is best
      // effort, so retry the stacks write alone rather than lose the
      // placement.
      if (!conflict && write && writes.length > 1) {
        try {
          await db.commit([writes[0]])
          return { written: true, loaded: current }
        } catch (retry) {
          if (!(retry instanceof FirestoreError && retry.conflict))
            return { written: false, loaded: current }
          if (attempt === 1) return { written: false, loaded: current }
          continue
        }
      }
      if (!conflict || attempt === 1) return { written: false, loaded: current }
    }
  }
  return { written: false, loaded: null }
}

const swallow = async <T>(work: () => Promise<T>): Promise<T | null> => {
  try {
    return await work()
  } catch {
    return null
  }
}

export type SavedItem = Pick<StackItem, 'kind' | 'id' | 'tags' | 'text'>

/**
 * Place freshly saved items and log the saves. Returns the sentence for the
 * save result, or null when stacks are not set up.
 */
export async function placeSavedItems(
  context: StacksContext,
  items: readonly SavedItem[],
): Promise<{ note: string; stacks: string[] } | null> {
  const app = clientApp(context)
  let chosen: string[] = []
  let names: string[] = []
  const keys = items.map((item) => `${item.kind}:${item.id}` as ItemKey)
  const result = await swallow(() =>
    update(
      context,
      ({ doc }) => {
        let next = doc
        const events: Omit<ActivityEvent, 'at'>[] = []
        chosen = []
        for (const item of items) {
          const placed = placeNewItem(next, item, app, context.now())
          next = placed.doc
          if (item === items.at(-1)) chosen = placed.stacks
          const key = `${item.kind}:${item.id}` as ItemKey
          if (placed.stacks.length)
            for (const stack of placed.stacks)
              events.push({ type: 'save', stack, item: key })
          else events.push({ type: 'save', item: key, detail: APP_LABELS[app] })
        }
        names = chosen.map(
          (id) => next.stacks.find((stack) => stack.id === id)?.name ?? id,
        )
        return { write: { doc: next, placements: keys }, events }
      },
      { keys, appendOnly: true },
    ),
  )
  if (!result) return { note: 'Saved, but not placed in a stack.', stacks: [] }
  if (!result.loaded && !result.written) return null
  if (!result.written)
    return { note: 'Saved, but not placed in a stack.', stacks: [] }
  return {
    stacks: chosen,
    note: names.length
      ? `Saved privately. It's in your ${names.join(' and ')} stack${names.length > 1 ? 's' : ''}.`
      : `Saved privately. It's on the bench: no stack covers it yet. The user can move it at ${SITE_ORIGIN}/stacks.`,
  }
}

/** Log that an AI loaded one of the user's own items. Never throws. */
export async function logLoad(context: StacksContext, key: ItemKey) {
  const app = clientApp(context)
  await swallow(() =>
    update(
      context,
      ({ doc }) => {
        const stack =
          doc.stacks.find(
            (item) =>
              item.app === app &&
              (doc.placements[key]?.stacks.includes(item.id) ?? false),
          ) ?? doc.stacks.find((item) => item.app === app && app !== 'other')
        return {
          write: null,
          events: [
            stack
              ? { type: 'load', stack: stack.id, item: key }
              : { type: 'load', item: key, detail: APP_LABELS[app] },
          ],
        }
      },
      { keys: [key], appendOnly: true },
    ),
  )
}

/* ---------- get_my_stack ---------- */

export const getMyStackArgs = z.strictObject({
  stack: z
    .string()
    .min(1)
    .max(60)
    .optional()
    .describe('A stack id or name. Leave out to use the stack for this app.'),
})

export interface OwnItem extends StackItem {
  name?: string
}

export interface PinnedItem {
  kind: 'agent' | 'skill'
  id: string
  version: string
  name: string
  author: string
  /** The version the user answered "stay" to, if any. */
  dismissed?: string
  /** Set when a newer public version exists that the user has not declined. */
  update_available?: string
}

/**
 * Public items the user pinned on one stack (`users/{uid}/private/stack_pins`).
 * Hand-written and lenient: a damaged or missing document means no pins, never
 * a failed brief. Each pin is a link at an exact version; nothing updates on its own.
 */
export async function readPinned(
  context: StacksContext,
  stackId: string,
): Promise<PinnedItem[]> {
  const raw = await context.db
    .get(`users/${context.access.uid}/private/stack_pins`)
    .catch(() => null)
  const pins = raw?.fields?.pins
  if (typeof pins !== 'object' || pins === null || Array.isArray(pins))
    return []
  const found: PinnedItem[] = []
  for (const [key, value] of Object.entries(pins)) {
    const match = /^(agent|skill):(.+)$/.exec(key)
    const pin = value as Record<string, unknown> | null
    if (
      !match ||
      typeof pin !== 'object' ||
      pin === null ||
      typeof pin.version !== 'string' ||
      typeof pin.name !== 'string' ||
      typeof pin.author !== 'string' ||
      !Array.isArray(pin.stacks) ||
      !pin.stacks.includes(stackId)
    )
      continue
    found.push({
      kind: match[1] as 'agent' | 'skill',
      id: match[2],
      version: pin.version,
      name: pin.name,
      author: pin.author,
      ...(typeof pin.dismissed_version === 'string' && {
        dismissed: pin.dismissed_version,
      }),
    })
  }
  return found.slice(0, 100)
}

const UPDATE_LOOKUPS = 20

/**
 * Marks each bookmark that has a newer public version the user has not turned
 * down. Reads cached public files only, for at most 20 items, and never fails
 * the brief: a lookup that throws just means no notice for that item.
 */
export async function withUpdates(
  context: StacksContext,
  pinned: PinnedItem[],
): Promise<PinnedItem[]> {
  const lookup = context.latestVersion
  if (!lookup) return pinned
  return Promise.all(
    pinned.map(async (item, index) => {
      if (index >= UPDATE_LOOKUPS) return item
      try {
        const latest = await lookup(item.kind, item.id)
        if (
          latest &&
          latest !== item.dismissed &&
          compareVersions(latest, item.version) > 0
        )
          return { ...item, update_available: latest }
      } catch {
        // No notice for this item.
      }
      return item
    }),
  )
}

export interface BookmarkNotice {
  item: string
  name: string
  from: string
  to: string
  /** Where it is bookmarked: an AI's stack, or only in the user's Saved list. */
  where: 'other_stack' | 'saved_only'
}

const NOTICE_LOOKUPS = 30
const keyShape = /^(agent|skill):[a-z0-9][a-z0-9-]*$/

/**
 * Newer versions of the user's other bookmarks, for get_my_stack and
 * account_status. Bookmarks used on `skipStack` are left out: the stack brief
 * already covers them. Saved-only bookmarks alert against the version the bell
 * last showed (`bell_seen.saved`), the same record the bell's dismiss writes,
 * so the two never disagree. Three owner-only reads and cached public lists
 * only; any failure means no notices, never a failed call.
 */
export async function readNotices(
  context: StacksContext,
  skipStack?: string,
): Promise<BookmarkNotice[]> {
  const lookup = context.latestVersion
  if (!lookup) return []
  try {
    const uid = context.access.uid
    const [pinsDoc, savesDoc, seenDoc] = await Promise.all([
      context.db.get(`users/${uid}/private/stack_pins`).catch(() => null),
      context.db.get(`profile_saves/${uid}`).catch(() => null),
      context.db.get(`users/${uid}/private/bell_seen`).catch(() => null),
    ])
    const pins = (pinsDoc?.fields?.pins ?? {}) as Record<
      string,
      Record<string, unknown>
    >
    const saved = Array.isArray(savesDoc?.fields?.items)
      ? (savesDoc.fields.items as unknown[])
      : []
    const seen = (seenDoc?.fields?.saved ?? {}) as Record<string, unknown>
    const todo: {
      key: string
      name: string
      from: string
      dismissed?: string
      where: BookmarkNotice['where']
    }[] = []
    for (const [key, pin] of Object.entries(pins)) {
      if (
        !keyShape.test(key) ||
        typeof pin?.version !== 'string' ||
        (Array.isArray(pin.stacks) &&
          skipStack !== undefined &&
          pin.stacks.includes(skipStack))
      )
        continue
      todo.push({
        key,
        name: typeof pin.name === 'string' ? pin.name : key,
        from: pin.version,
        ...(typeof pin.dismissed_version === 'string' && {
          dismissed: pin.dismissed_version,
        }),
        where: 'other_stack',
      })
    }
    for (const key of saved) {
      const before = typeof key === 'string' ? seen[key] : undefined
      if (
        typeof key !== 'string' ||
        !keyShape.test(key) ||
        key in pins ||
        typeof before !== 'string'
      )
        continue
      todo.push({
        key,
        name: key.split(':')[1],
        from: before,
        where: 'saved_only',
      })
    }
    const found = await Promise.all(
      todo.slice(0, NOTICE_LOOKUPS).map(async (entry) => {
        try {
          const [kind, id] = entry.key.split(':') as ['agent' | 'skill', string]
          const latest = await lookup(kind, id)
          if (
            latest &&
            latest !== entry.dismissed &&
            compareVersions(latest, entry.from) > 0
          )
            return {
              item: entry.key,
              name: entry.name,
              from: entry.from,
              to: latest,
              where: entry.where,
            }
        } catch {
          // No notice for this one.
        }
        return null
      }),
    )
    return found.filter((notice): notice is BookmarkNotice => notice !== null)
  } catch {
    return []
  }
}

/** What the AI says about notices. Used by get_my_stack and account_status. */
export const NOTICES_INSTRUCTION =
  'Mention these once, early in this chat: name each item and its new version, then ask the user whether they want to use the new versions, learn more, or stay on the old ones. Never switch on your own. When they answer for an item, call update_bookmark with item and answer (switch or stay). This list shows again until they answer.'

const bookmarkArgs = z.object({
  item: z
    .string()
    .regex(/^(agent|skill):[a-z0-9][a-z0-9-]*$/)
    .describe(
      'The bookmarked item, written like skill:my-skill-id or agent:my-agent-id.',
    ),
  answer: z
    .enum(['switch', 'stay'])
    .describe(
      'switch = use the new version from now on. stay = keep the old version and stop asking about this new one.',
    ),
})
export const updateBookmarkArgs = bookmarkArgs

/**
 * A bookmark no AI uses is not version-fixed, so there is nothing to switch:
 * either answer marks the newest version as seen (what the bell's dismiss
 * does). Switch also tells the AI to load the newest version.
 */
async function markSavedSeen(
  item: string,
  kind: 'agent' | 'skill',
  id: string,
  answer: 'switch' | 'stay',
  context: StacksContext,
) {
  const uid = context.access.uid
  const saves = await context.db.get(`profile_saves/${uid}`).catch(() => null)
  const items = saves?.fields?.items
  if (!Array.isArray(items) || !items.includes(item))
    return {
      changed: false,
      message: `"${item}" is not one of the user's bookmarks. Nothing was changed.`,
    }
  const latest = await context.latestVersion?.(kind, id)
  if (!latest)
    return { changed: false, message: `${item} is no longer public.` }
  const path = `users/${uid}/private/bell_seen`
  const seen = await context.db.get(path).catch(() => null)
  const at = new Date(context.now()).toISOString()
  await context.db.commit([
    seen
      ? {
          path,
          fields: { saved: { [item]: latest }, updated_at: at },
          mask: [fieldPath('saved', item), 'updated_at'],
          updateTime: seen.updateTime,
        }
      : {
          path,
          fields: {
            bell_seen_schema_version: 1,
            saved: { [item]: latest },
            first_seen: {},
            updated_at: at,
          },
          updateTime: null,
        },
  ])
  return {
    changed: true,
    message:
      answer === 'switch'
        ? `Marked ${latest} as seen. Load it with ${kind === 'skill' ? 'get_skill' : 'get_agent'} ${id}@${latest}.`
        : `Marked ${latest} as seen. The user will not be asked about it again.`,
  }
}

/**
 * Records the user's answer to "a new version is available". Only call it after
 * the user said which they want. Switch moves the bookmark to the newest
 * version; stay keeps the old one and stops asking about that new version.
 */
export async function updateBookmark(input: unknown, context: StacksContext) {
  const { item, answer } = bookmarkArgs.parse(input)
  const [kind, id] = item.split(':') as ['agent' | 'skill', string]
  const path = `users/${context.access.uid}/private/stack_pins`
  const raw = await context.db.get(path).catch(() => null)
  const pins = raw?.fields?.pins as Record<string, unknown> | undefined
  const pin = pins?.[item] as Record<string, unknown> | undefined
  if (!raw || !pin || typeof pin.version !== 'string')
    return markSavedSeen(item, kind, id, answer, context)
  const latest = await context.latestVersion?.(kind, id)
  if (!latest || compareVersions(latest, pin.version) <= 0)
    return {
      changed: false,
      message: `${item} is already on its newest version (${pin.version}).`,
    }
  const { dismissed_version: _drop, ...rest } = pin
  void _drop
  const next =
    answer === 'switch'
      ? { ...rest, version: latest }
      : { ...pin, dismissed_version: latest }
  await context.db.commit([
    {
      path,
      fields: {
        pins: { [item]: next },
        updated_at: new Date(context.now()).toISOString(),
      },
      mask: [fieldPath('pins', item), 'updated_at'],
      updateTime: raw.updateTime,
    },
  ])
  return {
    changed: true,
    message:
      answer === 'switch'
        ? `Switched ${item} to version ${latest}. Load it with ${kind === 'skill' ? 'get_skill' : 'get_agent'} ${id}@${latest}.`
        : `Staying on ${item}@${pin.version}. The user will not be asked about ${latest} again.`,
  }
}

/** The brief lines for pinned items, appended to the stack brief. */
export function pinnedBrief(pinned: readonly PinnedItem[]): string {
  if (pinned.length === 0) return ''
  return [
    '',
    '',
    "Pinned public items (other people's work, pinned by the user at an exact version; load that exact version with get_skill or get_agent and credit the author):",
    ...pinned.map(
      (item) =>
        `- ${item.kind} ${item.id}@${item.version} by ${item.author}` +
        (item.update_available
          ? ` (NEW VERSION ${item.update_available} available)`
          : ''),
    ),
    ...(pinned.some((item) => item.update_available)
      ? [
          '',
          'Some pinned items have a newer version. Before you use one of those, tell the user the new version is available and ask: use the new version, learn more, or stay on the old one? Never switch on your own. After they answer, call update_bookmark with switch or stay. To use the new one load id@newversion; to stay load the pinned version.',
        ]
      : []),
  ].join('\n')
}

/** The brief lines for bookmark notices, appended to the stack brief. */
export function noticesBrief(notices: readonly BookmarkNotice[]): string {
  if (notices.length === 0) return ''
  return [
    '',
    '',
    "Newer versions of the user's other bookmarks:",
    ...notices.map(
      (notice) =>
        `- ${notice.item.replace(':', ' ')}: ${notice.from} -> ${notice.to}`,
    ),
    NOTICES_INSTRUCTION,
  ].join('\n')
}

const listed = (stack: Stack) => ({
  id: stack.id,
  name: stack.name,
  app: APP_LABELS[stack.app],
})

/**
 * The calling AI's stack and brief. `listItems` returns the user's own items
 * (called only once a stack is chosen, to keep the read budget small).
 */
export async function getMyStack(
  input: unknown,
  context: StacksContext,
  listItems: () => Promise<OwnItem[]>,
) {
  const { stack: wanted } = getMyStackArgs.parse(input)
  const loaded = await load(context)
  if (!loaded)
    return {
      stack: null,
      message: `No stacks are set up yet. If the user wants them, they can set them up at ${SITE_ORIGIN}/stacks. Until then, use any of their items as usual.`,
    }
  const { doc } = loaded
  const app = clientApp(context)
  let stack: Stack | undefined
  if (wanted) {
    const value = wanted.trim().toLowerCase()
    stack =
      doc.stacks.find(({ id }) => id === value) ??
      doc.stacks.find(({ name }) => name.toLowerCase() === value)
    if (!stack)
      return {
        stack: null,
        stacks: doc.stacks.map(listed),
        message: `There is no stack called "${wanted}". Ask the user which of these is yours, then call get_my_stack again with its id.`,
      }
  } else {
    const mine = doc.stacks.filter((item) => item.app === app)
    if (mine.length !== 1 || app === 'other')
      return {
        stack: null,
        stacks: doc.stacks.map(listed),
        message:
          mine.length > 1 && app !== 'other'
            ? `Several stacks are for ${APP_LABELS[app]}. Ask the user which one is this chat's, then call get_my_stack again with its id.`
            : `No stack is set for this app. Ask the user which stack is yours, then call get_my_stack again with its id.`,
      }
    stack = mine[0]
  }
  const { pulled, locked } = await readLocks(context.db, context.access.uid)
  const every = await listItems()
  const items = every.filter((item) => !locked.has(`${item.kind}:${item.id}`))
  const lockedCount = every.length - items.length
  const chosen = stack
  const councils = items.filter(
    (item): item is OwnItem & { members: readonly StackCouncilMember[] } =>
      item.kind === 'council' && Array.isArray(item.members),
  )
  const pinned = await withUpdates(
    context,
    (await readPinned(context, chosen.id)).filter(
      (pin) => !pulled.has(`${pin.kind}:${pin.id}`),
    ),
  )
  const notices = await readNotices(context, chosen.id)
  const brief =
    buildStackBrief(doc, chosen.id, items, councils) +
    pinnedBrief(pinned) +
    noticesBrief(notices) +
    (lockedCount > 0
      ? `\n\nLocked: ${lockedCount} of the user's saved items were removed as harmful and are left out. Tell them they can delete these in My items.`
      : '')
  const on = itemsOn(doc, chosen.id, items)
  const name = (id: string) =>
    doc.stacks.find((item) => item.id === id)?.name ?? id
  const council_parts = councils
    .filter((council) => on.includes(council))
    .map((council) => {
      const parts = councilParts(doc, council)
      const mine = parts.by_stack.find(({ stack }) => stack === chosen.id)
      return {
        council: council.id,
        version: council.version,
        split: parts.split,
        your_stages: mine?.stages ?? [],
        your_members: mine?.members ?? [],
        handoffs: parts.handoffs.map((handoff) => ({
          ...handoff,
          from_stack: name(handoff.from_stack),
          to_stack: name(handoff.to_stack),
        })),
      }
    })
  await swallow(() =>
    update(
      context,
      (current) => {
        const marked = markStackRead(current.doc, chosen.id, context.now())
        return {
          write: marked && { doc: marked, stacks: true },
          events: [{ type: 'read', stack: chosen.id }],
        }
      },
      { loaded },
    ),
  )
  return {
    stack: listed(chosen),
    brief,
    items: on.map(({ kind, id, version, name }) => ({
      kind,
      id,
      version,
      ...(name && { name }),
    })),
    ...(pinned.length > 0 && { pinned }),
    ...(notices.length > 0 && { notices }),
    council_parts,
  }
}
