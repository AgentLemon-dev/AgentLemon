/**
 * Pinned public items in a stack (README section 4, 2026-12-11 and 2026-12-12).
 *
 * `users/{uid}/private/stack_pins` is owner-only. A pin is a link to someone
 * else's public agent or skill at the version the user chose. It never copies
 * the item and never updates by itself. The update bell finds new versions in
 * the browser by comparing a pin with the public catalog files.
 */
import { compareVersions } from './semver'

export const STACK_PINS_SCHEMA_VERSION = 1
export const MAX_PINS = 100

export type PinKind = 'agent' | 'skill'
export type PinKey = `${PinKind}:${string}`

export interface Pin {
  /** The version the user chose. */
  version: string
  /** Display name of the item when it was pinned. */
  name: string
  /** Author credit, shown wherever the pin is shown. */
  author: string
  /** Stack ids that hold this pin. At least one. */
  stacks: string[]
  /** A newer version the user chose to ignore. */
  dismissed_version?: string
  /** ISO 8601. */
  pinned_at: string
}

export interface StackPinsDoc {
  stack_pins_schema_version: typeof STACK_PINS_SCHEMA_VERSION
  pins: Record<PinKey, Pin>
  /** ISO 8601. */
  updated_at: string
}

export const pinKey = (kind: PinKind, id: string): PinKey => `${kind}:${id}`

export function emptyPins(now: Date): StackPinsDoc {
  return {
    stack_pins_schema_version: STACK_PINS_SCHEMA_VERSION,
    pins: {},
    updated_at: now.toISOString(),
  }
}

const KEY = /^(agent|skill):[A-Za-z0-9][A-Za-z0-9._-]{0,1499}$/
const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max

/** Strict reader. Returns null for anything that is not a valid document. */
export function readStackPins(value: unknown): StackPinsDoc | null {
  if (typeof value !== 'object' || value === null) return null
  const raw = value as Record<string, unknown>
  const topKeys = Object.keys(raw)
  if (
    topKeys.length !== 3 ||
    raw.stack_pins_schema_version !== STACK_PINS_SCHEMA_VERSION ||
    !isText(raw.updated_at, 40) ||
    typeof raw.pins !== 'object' ||
    raw.pins === null ||
    Array.isArray(raw.pins)
  )
    return null
  const entries = Object.entries(raw.pins as Record<string, unknown>)
  if (entries.length > MAX_PINS) return null
  const pins: Record<string, Pin> = {}
  for (const [key, entry] of entries) {
    if (!KEY.test(key) || typeof entry !== 'object' || entry === null)
      return null
    const pin = entry as Record<string, unknown>
    const allowed = [
      'version',
      'name',
      'author',
      'stacks',
      'dismissed_version',
      'pinned_at',
    ]
    if (Object.keys(pin).some((name) => !allowed.includes(name))) return null
    if (
      !isText(pin.version, 40) ||
      !isText(pin.name, 200) ||
      !isText(pin.author, 100) ||
      !isText(pin.pinned_at, 40) ||
      !Array.isArray(pin.stacks) ||
      pin.stacks.length > 12 ||
      !pin.stacks.every((id) => isText(id, 60)) ||
      (pin.dismissed_version !== undefined &&
        !isText(pin.dismissed_version, 40))
    )
      return null
    pins[key] = pin as unknown as Pin
  }
  return {
    stack_pins_schema_version: STACK_PINS_SCHEMA_VERSION,
    pins: pins as Record<PinKey, Pin>,
    updated_at: raw.updated_at as string,
  }
}

/** Pin an item to a stack at a version. Pinning again moves it to that version. */
export function addPin(
  doc: StackPinsDoc,
  item: {
    kind: PinKind
    id: string
    version: string
    name: string
    author: string
  },
  stackId: string,
  now: Date,
): StackPinsDoc {
  const key = pinKey(item.kind, item.id)
  const current = doc.pins[key]
  if (!current && Object.keys(doc.pins).length >= MAX_PINS)
    throw new Error(`You can pin at most ${MAX_PINS} items.`)
  const stacks = [...new Set([...(current?.stacks ?? []), stackId])]
  const { dismissed_version: _drop, ...rest } = current ?? ({} as Pin)
  void _drop
  return {
    ...doc,
    updated_at: now.toISOString(),
    pins: {
      ...doc.pins,
      [key]: {
        ...rest,
        version: item.version,
        name: item.name.slice(0, 200),
        author: item.author.slice(0, 100),
        stacks,
        pinned_at:
          current?.version === item.version
            ? current.pinned_at
            : now.toISOString(),
      },
    },
  }
}

/**
 * Take a pin off one stack; with no stack left the pin is deleted. With
 * `keep`, it stays in the list with no AI (a bookmark in "Not in an AI yet").
 */
export function removePin(
  doc: StackPinsDoc,
  key: PinKey,
  stackId: string,
  now: Date,
  keep = false,
): StackPinsDoc {
  const current = doc.pins[key]
  if (!current) return doc
  const stacks = current.stacks.filter((id) => id !== stackId)
  const { [key]: _gone, ...others } = doc.pins
  void _gone
  return {
    ...doc,
    updated_at: now.toISOString(),
    pins: (stacks.length || keep
      ? { ...others, [key]: { ...current, stacks } }
      : others) as Record<PinKey, Pin>,
  }
}

/** Ignore the current newer version ("Keep v1.1.0"). A later release shows again. */
export function dismissUpdate(
  doc: StackPinsDoc,
  key: PinKey,
  version: string,
  now: Date,
): StackPinsDoc {
  const current = doc.pins[key]
  if (!current) return doc
  return {
    ...doc,
    updated_at: now.toISOString(),
    pins: { ...doc.pins, [key]: { ...current, dismissed_version: version } },
  }
}

/** Apply an update: the pin moves to the new version. Only the user does this. */
export function applyUpdate(
  doc: StackPinsDoc,
  key: PinKey,
  version: string,
  now: Date,
): StackPinsDoc {
  const current = doc.pins[key]
  if (!current) return doc
  const { dismissed_version: _drop, ...rest } = current
  void _drop
  return {
    ...doc,
    updated_at: now.toISOString(),
    pins: { ...doc.pins, [key]: { ...rest, version } },
  }
}

export interface PinUpdate {
  key: PinKey
  kind: PinKind
  id: string
  name: string
  author: string
  stacks: string[]
  from: string
  /** The current public version; null when the item is no longer public. */
  to: string | null
  /** When the item was last updated (from the public files); not stored. */
  updated?: string
}

/**
 * Pins that need a notice. `current` maps a key to the item's public version,
 * or leaves it out when the item is not public any more. A version the user
 * dismissed does not show again until a newer one is released.
 */
export function findUpdates(
  doc: StackPinsDoc,
  current: ReadonlyMap<PinKey, string>,
  updatedAt: ReadonlyMap<PinKey, string> = new Map(),
): PinUpdate[] {
  const updates: PinUpdate[] = []
  for (const [key, pin] of Object.entries(doc.pins) as [PinKey, Pin][]) {
    const latest = current.get(key) ?? null
    const [kind, ...rest] = key.split(':')
    const base = {
      key,
      kind: kind as PinKind,
      id: rest.join(':'),
      name: pin.name,
      author: pin.author,
      stacks: pin.stacks,
      from: pin.version,
      updated: updatedAt.get(key),
    }
    if (latest === null) {
      if (pin.dismissed_version !== 'removed')
        updates.push({ ...base, to: null })
      continue
    }
    if (compareVersions(latest, pin.version) <= 0) continue
    if (
      pin.dismissed_version &&
      compareVersions(latest, pin.dismissed_version) <= 0
    )
      continue
    updates.push({ ...base, to: latest })
  }
  // Newest first. Items with no date (no longer public) follow, by name.
  return updates.sort(
    (a, b) =>
      (b.updated ?? '').localeCompare(a.updated ?? '') ||
      a.name.localeCompare(b.name),
  )
}

/** The prompt the Copy prompt button puts on the clipboard. */
export function updatePrompt(update: PinUpdate): string {
  const noun = update.kind
  if (update.to === null)
    return `In AgentLemon, the ${noun} "${update.name}" (id ${update.id}) is no longer public. Using the AgentLemon connector, look up version ${update.from} if you can and tell me what it did, so I can decide whether to keep my copy or replace it.`
  return `Using the AgentLemon connector, compare the ${noun} "${update.name}" (id ${update.id}) version ${update.from} with version ${update.to}. Load both versions, then tell me in plain words what changed, whether it changes the results I get, and whether I should update. Do not change anything in my account.`
}

/** "Keep vX": ignore this newer version (or the removal) until a later release. */
export function applyUpdateKeep(
  doc: StackPinsDoc,
  update: Pick<PinUpdate, 'key' | 'to'>,
  now: Date,
): StackPinsDoc {
  return dismissUpdate(doc, update.key, update.to ?? 'removed', now)
}

/**
 * The brief lines for pinned items. The connector has its own copy of this
 * (it cannot import site code without a workflow change); a test keeps the
 * two identical.
 */
export function pinnedBriefText(
  doc: StackPinsDoc | null,
  stackId: string,
): string {
  const rows = Object.entries(doc?.pins ?? {})
    .filter(([, pin]) => pin.stacks.includes(stackId))
    .map(
      ([key, pin]) =>
        `- ${key.replace(':', ' ')}@${pin.version} by ${pin.author}`,
    )
  if (rows.length === 0) return ''
  return [
    '',
    '',
    "Pinned public items (other people's work, pinned by the user at an exact version; load that exact version with get_skill or get_agent and credit the author):",
    ...rows,
  ].join('\n')
}
