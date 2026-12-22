import { useEffect, useState } from 'react'
import type { SeoKind } from './seoNames'
import { loadSeoNames } from './seoTags'

/**
 * The search name of a public item, or null until it loads or when the item
 * has none (private and friends-only items never do). Shown as a small line
 * on the item's page, so the title search engines read matches visible text.
 */
export function useSeoName(kind: SeoKind, id: string): string | null {
  const [title, setTitle] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    void loadSeoNames().then(
      (all) => active && setTitle(all?.[kind][id]?.title ?? null),
    )
    return () => {
      active = false
      setTitle(null)
    }
  }, [kind, id])
  return title
}
