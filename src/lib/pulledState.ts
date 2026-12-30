/**
 * Whether a listed item is still down. Pure, so it can be tested.
 * A catalog built after the list last changed already shows the truth: removed
 * items are not in it and approved ones are. Before that, only the live query
 * can say an item is approved again.
 */
import { LIVE_CLOCK_SLACK_MS, type LiveDelta } from './liveMerge'

/** The list date is written by an admin's browser, hence the slack. */
export function catalogIsNewer(
  built: string | undefined,
  listChanged: string,
): boolean {
  return Date.parse(built ?? '') > Date.parse(listChanged) + LIVE_CLOCK_SLACK_MS
}

/** `kind:id` of items the live query returned after the list last changed. */
export function liveKeys(
  live: LiveDelta | null,
  listChanged: string,
): ReadonlySet<string> {
  if (!live?.readAt || !(live.readAt > Date.parse(listChanged)))
    return new Set()
  return new Set([
    ...live.skills.map((s) => `skill:${s.id}`),
    ...live.agents.map((a) => `agent:${a.id}`),
  ])
}

/** Listed items that pages must hide. */
export function hiddenKeys(
  listed: ReadonlySet<string>,
  listChanged: string,
  built: string | undefined,
  live: LiveDelta | null,
): ReadonlySet<string> {
  if (catalogIsNewer(built, listChanged)) return new Set()
  const back = liveKeys(live, listChanged)
  return new Set([...listed].filter((key) => !back.has(key)))
}
