import { agentRepository } from '@/lib/agentRepository'
import type { CatalogEntry } from '@/lib/copyStack'
import { skillRepository } from '@/lib/skillRepository'

/** Every public agent and skill by `kind:id`, read from the static catalog files. */
export async function loadCatalog(): Promise<Map<string, CatalogEntry>> {
  const [agents, skills] = await Promise.all([
    agentRepository.listAgents(),
    skillRepository.listSkills(),
  ])
  if (skills.state === 'error')
    throw new Error('The catalog could not be read.')
  const map = new Map<string, CatalogEntry>()
  for (const a of agents)
    map.set(`agent:${a.id}`, {
      version: a.version,
      name: a.name,
      author: a.author.name,
    })
  for (const s of skills.skills)
    map.set(`skill:${s.id}`, {
      version: s.version,
      name: s.name,
      author: s.author.name,
    })
  return map
}
