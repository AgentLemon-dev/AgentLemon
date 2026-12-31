/** A number beside a Review queue tab: authors waiting for a second look. */
export function AskedBadge({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-line bg-surface px-1 text-xs font-semibold text-fg">
      {count}
      <span className="sr-only">
        {' '}
        review {count === 1 ? 'request' : 'requests'}
      </span>
    </span>
  )
}
