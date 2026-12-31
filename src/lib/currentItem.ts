import { useEffect, useState } from 'react'
import type { AgentManifest } from '../types/agent'
import type { SkillIndexEntry } from '../types/skill'
import { createSkillRepository } from './skillRepository'

// A browser keeps skills.json and catalog.json for five minutes, so a link to
// something just published can look missing. These ask the site whether the
// list changed. They read a public file only, never Firestore.

export async function currentSkill(
  id: string,
): Promise<SkillIndexEntry | null> {
  const list = createSkillRepository((input, init) =>
    fetch(input, { ...init, cache: 'no-cache' }),
  )
  return (await list.listSkills()).skills.find((s) => s.id === id) ?? null
}

export async function currentAgent(id: string): Promise<AgentManifest | null> {
  const [response, { parsePublicCatalog }] = await Promise.all([
    fetch('/catalog.json', {
      cache: 'no-cache',
      signal: AbortSignal.timeout(5000),
    }),
    import('./manifestSchema'),
  ])
  if (!response.ok) return null
  const agents = parsePublicCatalog(await response.json())
  return agents.find((a) => a.id === id) ?? null
}

/**
 * Asks once for an item the kept list does not have. `missing` is its id, or
 * null when there is nothing to look for. `pending` is true until the answer.
 */
export function useCurrentItem<T>(
  missing: string | null,
  load: (id: string) => Promise<T | null>,
): { item: T | null; pending: boolean } {
  const [answer, setAnswer] = useState<{ id: string; item: T | null }>()
  useEffect(() => {
    if (!missing) return
    let active = true
    load(missing)
      .catch(() => null)
      .then((item) => active && setAnswer({ id: missing, item }))
    return () => {
      active = false
    }
  }, [missing, load])
  const known = answer && answer.id === missing ? answer : null
  return { item: known?.item ?? null, pending: !!missing && !known }
}
