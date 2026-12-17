/**
 * The starter stack a brand-new account can add with one press: three public
 * items, pinned to the stacks the person picks (README section 4, 2026-12-17).
 * Pins are links to the public originals, credited to their authors, so
 * nothing is copied and nothing new is stored. A starter item that is no
 * longer public is skipped.
 */
import type { CatalogEntry } from './copyStack'
import type { PinKind } from './stackPins'

export interface StarterItem {
  kind: PinKind
  id: string
  /** The name people see. Skill names in the catalog are slugs. */
  title: string
  /** One plain line for the picker. */
  blurb: string
}

export const STARTER_ITEMS: readonly StarterItem[] = [
  {
    kind: 'skill',
    id: 'concept-explainer',
    title: 'Concept Explainer',
    blurb: 'Explains one concept at your level, with examples.',
  },
  {
    kind: 'skill',
    id: 'cover-letter-drafter',
    title: 'Cover Letter Drafter',
    blurb: 'Drafts a role-specific cover letter from a job posting.',
  },
  {
    kind: 'agent',
    id: 'exam-prep-coach',
    title: 'Exam Prep Coach',
    blurb: 'Builds a study plan and quizzes you on weak spots.',
  },
]

export interface StarterRow extends StarterItem {
  version: string
  name: string
  author: string
}

/** The starter items that are still in the public catalog, with their versions. */
export function resolveStarter(
  catalog: ReadonlyMap<string, CatalogEntry>,
): StarterRow[] {
  const rows: StarterRow[] = []
  for (const item of STARTER_ITEMS) {
    const found = catalog.get(`${item.kind}:${item.id}`)
    if (found) rows.push({ ...item, ...found, name: item.title })
  }
  return rows
}
