/**
 * The Settings sections, in the order the side list shows them. `account`
 * sections ask for sign-in; `appearance` is open to everyone.
 */
export const SETTINGS_SECTIONS = [
  { id: 'general', label: 'General', account: false },
  { id: 'appearance', label: 'Appearance', account: false },
  { id: 'privacy', label: 'Privacy and followers', account: true },
  { id: 'blocked', label: 'Blocked people', account: true },
  { id: 'email', label: 'Email', account: true },
  { id: 'connections', label: 'AI connections', account: true },
  { id: 'account', label: 'Account', account: true },
  // Shown to admins only (SettingsPage hides it for everyone else).
  { id: 'testaccounts', label: 'Admin: test accounts', account: true },
] as const

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id']

export const DEFAULT_SETTINGS_SECTION: SettingsSectionId = 'general'

/** Old `/settings#settings-...` links keep working: each anchor names a section. */
const HASH_SECTIONS: Record<string, SettingsSectionId> = {
  'settings-profile': 'general',
  'settings-preferences': 'general',
  'settings-appearance': 'appearance',
  'settings-privacy': 'privacy',
  'settings-email': 'email',
  'settings-connector': 'connections',
  'settings-connected-apps': 'connections',
  'settings-stacks-activity': 'connections',
  'settings-account': 'account',
  'settings-signin': 'general',
}

function isSectionId(value: string | null): value is SettingsSectionId {
  return SETTINGS_SECTIONS.some((s) => s.id === value)
}

/** The section named by `?section=`, else by the old `#settings-...` anchor. */
export function sectionFromLocation(
  search: string,
  hash: string,
): SettingsSectionId {
  const fromQuery = new URLSearchParams(search).get('section')
  if (isSectionId(fromQuery)) return fromQuery
  return HASH_SECTIONS[hash.replace(/^#/, '')] ?? DEFAULT_SETTINGS_SECTION
}

export function sectionPath(id: SettingsSectionId): string {
  return id === DEFAULT_SETTINGS_SECTION
    ? '/settings'
    : `/settings?section=${id}`
}
