import type { ItemRef } from '../types/skill'
import { createPublicCouncilReader, publicCouncils } from './councilPublic'

// Asks the site whether each file changed instead of trusting the kept copy.
const asked = createPublicCouncilReader(async (path) => {
  const response = await fetch('/' + path, {
    cache: 'no-cache',
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) throw new Error('Public item unavailable.')
  return response.json()
})

/**
 * A browser keeps each public file for five minutes, so right after a publish
 * one can be older than another and a council looks unavailable. Before a page
 * says so, it asks the site for current copies once.
 */
export const currentCouncils = {
  member: (ref: ItemRef) =>
    publicCouncils.member(ref).catch(() => asked.member(ref)),
  get: (id: string, version?: string) =>
    publicCouncils.get(id, version).catch(() => asked.get(id, version)),
}
