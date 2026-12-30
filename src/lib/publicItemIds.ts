import type { ItemKind } from './analyticsPage'

/**
 * Is this id in the public files? False on any doubt, and for a brand-new item
 * until the next export. The readers load on demand, so the startup bundle
 * does not grow.
 */
export async function isPublicItem(
  kind: ItemKind,
  id: string,
): Promise<boolean> {
  try {
    if (kind === 'agent') {
      const { agentRepository } = await import('./agentRepository')
      return (await agentRepository.getAgent(id))?.visibility === 'public'
    }
    if (kind === 'skill') {
      const { skillRepository } = await import('./skillRepository')
      const { skills } = await skillRepository.listSkills()
      return skills.some((skill) => skill.id === id)
    }
    const { publicCouncils } = await import('../services/councilPublic')
    return (await publicCouncils.list()).some((council) => council.id === id)
  } catch {
    return false
  }
}
