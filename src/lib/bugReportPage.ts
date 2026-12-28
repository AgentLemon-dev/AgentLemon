/** Used when the person gives no page. The stored rules need a path starting with "/". */
export const NO_PAGE_GIVEN = '/not-given'

/** A page address that is safe to prefill: a same-site path on one line, or ''. */
export function cleanPagePath(value: string | null | undefined): string {
  const path = (value ?? '').trim()
  if (!path.startsWith('/') || path.startsWith('//')) return ''
  if (/[\r\n]/.test(path)) return ''
  return path.slice(0, 2048)
}
