/**
 * Pure helpers for the live layer: which time window to ask Firestore for, and
 * how newly approved items are laid over the static catalog. No Firestore code
 * here, so the pages that merge stay free of it until the live query runs.
 */
import type { AgentManifest } from '../types/agent'
import type { SkillIndexEntry, SkillManifest } from '../types/skill'

/**
 * How far before the catalog's build time to look. An item's `updated_at` is
 * written when its author saves, not when it is approved, so an item that
 * waited for review across a build would be missed by a narrower window.
 * One that waits longer than this (one hour) still goes live at the
 * rebuild a few minutes after its approval.
 */
export const LIVE_WINDOW_MS = 60 * 60 * 1000
/** The newest changes asked for per kind. */
export const LIVE_LIMIT = 10
/** One fetch per tab every two minutes, however many pages are opened. */
export const LIVE_REFRESH_MS = 2 * 60 * 1000
/** Items dated further ahead than this are ignored: the date is written by the author's browser. */
export const LIVE_CLOCK_SLACK_MS = 5 * 60 * 1000

/** The latest item date the live query accepts. */
export function liveUntil(now = Date.now()): string {
  return new Date(now + LIVE_CLOCK_SLACK_MS).toISOString()
}

/** The ISO time to ask from, or null when the build time is unknown. */
export function liveSince(builtAt: string | undefined): string | null {
  if (!builtAt) return null
  const built = Date.parse(builtAt)
  if (!Number.isFinite(built)) return null
  return new Date(built - LIVE_WINDOW_MS).toISOString()
}

export interface LiveDelta {
  skills: SkillIndexEntry[]
  agents: AgentManifest[]
  /** When the query was sent. Missing on the empty delta. */
  readAt?: number
}

export const EMPTY_DELTA: LiveDelta = { skills: [], agents: [] }

/**
 * Lays live entries over the static list. A live entry replaces the static
 * one with the same id, except when a different author holds that id in the
 * catalog: seeds and earlier owners keep their id, as the export decides.
 * The static list is never shortened, so a live item can only add or update.
 */
export function mergeLive<T extends { id: string; author: { uid: string } }>(
  base: readonly T[],
  live: readonly T[] | undefined,
): T[] {
  if (!live || live.length === 0) return base as T[]
  const byId = new Map(base.map((item) => [item.id, item]))
  for (const item of live) {
    const held = byId.get(item.id)
    if (held && held.author.uid !== item.author.uid) continue
    byId.set(item.id, item)
  }
  return [...byId.values()]
}

/** The index line for a skill: its files listed without their text. */
export function skillIndexEntry(skill: SkillManifest): SkillIndexEntry {
  const s = skill as SkillManifest & {
    thumbs_up?: number
    thumbs_down?: number
  }
  return {
    ...skill,
    thumbs_up: s.thumbs_up ?? skill.stats?.thumbs_up ?? 0,
    thumbs_down: s.thumbs_down ?? skill.stats?.thumbs_down ?? 0,
    files: skill.files.map(({ path, kind, content }) => ({
      path,
      kind,
      bytes: new TextEncoder().encode(content).length,
    })),
  } as SkillIndexEntry
}

/** Sorted-key JSON, so two copies of the same record compare equal. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([x], [y]) => (x < y ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
      .join(',')}}`
  return JSON.stringify(value)
}

const TEXT_FIELDS = [
  'name',
  'title',
  'description',
  'tags',
  'framework',
  'tools_required',
  'input_schema',
  'output_schema',
  'prompt_blueprint',
] as const

/**
 * What a reader is told by an item, without its counts: the fields the review
 * reads, and for a skill its file list (path, kind, size).
 */
export function contentKey(item: object): string {
  const record = item as Record<string, unknown>
  const picked: Record<string, unknown> = {}
  for (const field of TEXT_FIELDS) picked[field] = record[field]
  if (Array.isArray(record.files))
    picked.files = record.files.map((f: Record<string, unknown>) => [
      f.path,
      f.kind,
      f.bytes ??
        (typeof f.content === 'string'
          ? new TextEncoder().encode(f.content).length
          : undefined),
    ])
  return stable(picked)
}

/**
 * Ids of live items whose text is newer than the static catalog: not in it, at
 * another version, or at the same version with other text. The review file
 * belongs to the static text, so these must show as Pending verification, not
 * carry an older Verified badge.
 */
export function newerThanStatic(
  live: readonly { id: string; version?: string }[],
  base: readonly { id: string; version?: string }[],
): string[] {
  const held = new Map(base.map((item) => [item.id, item]))
  return live
    .filter((item) => {
      const was = held.get(item.id)
      return (
        !was ||
        was.version !== item.version ||
        contentKey(was) !== contentKey(item)
      )
    })
    .map((item) => item.id)
}
