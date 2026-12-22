import { useSeoName } from '@/lib/useSeoName'
import type { SeoKind } from '@/lib/seoNames'

/** A small grey line with the item's search name. Nothing renders without one. */
export function SearchNameLine({
  kind,
  id,
  className = '',
}: {
  kind: SeoKind
  id: string
  className?: string
}) {
  const title = useSeoName(kind, id)
  if (!title) return null
  return <p className={`text-sm text-fg-muted ${className}`}>{title}</p>
}
