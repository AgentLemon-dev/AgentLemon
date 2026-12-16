import { displayAuthorHandle } from './authorBranding'

/**
 * Readable titles and owner-scoped ids for items (README section 4,
 * 2026-12-16). A skill's `name` must be a lowercase slug (Agent Skills
 * format), so its title is made from that slug: `binomial-option-pricing`
 * shows as "Binomial Option Pricing". Agents and councils already carry a
 * free name. Every item also shows `@owner/id`, so two items with the same
 * title never look the same.
 */
const ACRONYMS = new Set([
  'ai',
  'api',
  'capm',
  'csv',
  'dcf',
  'faq',
  'irr',
  'kpi',
  'lbo',
  'mcp',
  'npv',
  'okr',
  'pdf',
  'seo',
  'sql',
  'ui',
  'ux',
  'wacc',
])

export function titleFromSlug(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) =>
      ACRONYMS.has(word)
        ? word.toUpperCase()
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ')
}

/** The free display name, or a title made from the slug on older skills. */
export function skillTitle(skill: { name: string; title?: string }): string {
  return skill.title?.trim() || titleFromSlug(skill.name)
}

/** `@owner/id`, the identifier people see under an item's title. */
export function ownerScopedId(handle: string | undefined, id: string): string {
  return handle ? `@${displayAuthorHandle(handle)}/${id}` : id
}
