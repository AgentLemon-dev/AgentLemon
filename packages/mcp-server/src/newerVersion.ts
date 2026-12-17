import { compareVersions } from '../../../src/lib/semver'
import { SITE_ORIGIN } from '../../../src/services/connectorConfig'

/**
 * Added to get_skill and get_agent when the version that was loaded is older
 * than the newest public one. The AI must tell the user and let them choose;
 * nothing switches on its own.
 */
export function newerVersionNotice(
  kind: 'agent' | 'skill',
  id: string,
  loaded: string,
  latest: string | undefined,
) {
  if (!latest) return {}
  try {
    if (compareVersions(latest, loaded) <= 0) return {}
  } catch {
    return {}
  }
  const page =
    kind === 'skill'
      ? `${SITE_ORIGIN}/skills/${id}`
      : `${SITE_ORIGIN}/agents?agent=${id}`
  return {
    newer_version: {
      version: latest,
      page,
      message: `You loaded ${id}@${loaded}, but ${latest} is available. Before you use this ${kind}, tell the user a new version exists and ask: use the new version (${id}@${latest}), learn more (${page}), or stay on ${loaded}? If this item is one of their bookmarks, call update_bookmark with their answer.`,
    },
  }
}
