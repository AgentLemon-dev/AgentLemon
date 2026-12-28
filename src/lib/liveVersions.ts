import type { SkillManifest } from '../types/skill'

/**
 * Skill versions the live query already downloaded, by `id@version`. A page
 * for a skill approved since the last rebuild reads its files from here,
 * because the static version file does not exist yet.
 */
const versions = new Map<string, SkillManifest>()

export function rememberLiveVersions(skills: readonly SkillManifest[]) {
  versions.clear()
  for (const skill of skills)
    versions.set(`${skill.id}@${skill.version}`, skill)
}

export function liveVersion(id: string, version: string) {
  return versions.get(`${id}@${version}`)
}
