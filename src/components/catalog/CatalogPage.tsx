import { Search } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { cn } from '@/components/ui'
import { CATALOG_SORT_OPTIONS, type CatalogSort } from '@/lib/catalogSort'

export const catalogFieldClass =
  'h-11 sm:h-10 rounded-full border border-line bg-surface-2 px-4 text-sm text-fg placeholder:text-fg-muted focus:outline-none focus:ring-2 focus:ring-accent-fg'
export const catalogGridClass = 'grid gap-5 sm:grid-cols-2 xl:grid-cols-3'
export const catalogMessageClass = 'rounded-3xl bg-surface p-10 text-center'

export function CatalogPage({
  title,
  description,
  action,
  itemName,
  search,
  searchPlaceholder,
  onSearch,
  sort,
  onSort,
  resultCount,
  filters,
  resultActions,
  children,
}: {
  title: string
  description: string
  action: ReactNode
  itemName: 'skill' | 'council'
  search: string
  searchPlaceholder: string
  onSearch: (keyword: string) => void
  sort: CatalogSort
  onSort: (sort: CatalogSort) => void
  resultCount: number | undefined
  filters?: ReactNode
  resultActions?: ReactNode
  children: ReactNode
}) {
  const exploreId = useId()
  const sortName = useId()
  const plural = `${itemName}s`

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-12 sm:px-6 sm:pt-16">
      <div className="rounded-3xl bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-2xl">
            <h1
              tabIndex={-1}
              className="outline-none text-4xl font-semibold tracking-[-0.02em]"
            >
              {title}
            </h1>
            <p className="mt-3 text-fg-muted">{description}</p>
          </div>
          {action}
        </div>
      </div>

      <section aria-labelledby={exploreId} className="mt-8">
        <h2
          id={exploreId}
          className="mb-4 text-xl font-semibold tracking-tight"
        >
          Explore {plural}
        </h2>
        <div className="rounded-3xl bg-surface p-3 sm:p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Search {plural}</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-muted" />
              <input
                type="search"
                value={search}
                onChange={(event) => onSearch(event.target.value)}
                placeholder={searchPlaceholder}
                className={cn(catalogFieldClass, 'w-full pl-9')}
              />
            </label>
            {filters}
            <fieldset className="flex rounded-full bg-surface-2 p-1">
              <legend className="sr-only">Sort {plural}</legend>
              {CATALOG_SORT_OPTIONS.map(({ key, label }) => (
                <label key={key} className="flex-1 cursor-pointer">
                  <input
                    type="radio"
                    name={sortName}
                    value={key}
                    checked={sort === key}
                    onChange={() => onSort(key)}
                    className="peer sr-only"
                  />
                  <span className="flex h-11 items-center justify-center whitespace-nowrap rounded-full px-3 sm:h-9 text-sm font-medium text-fg-muted transition hover:text-fg peer-checked:bg-surface peer-checked:text-fg peer-focus-visible:outline-2 peer-focus-visible:outline-accent-fg">
                    {label}
                  </span>
                </label>
              ))}
            </fieldset>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-fg-muted">
            <span aria-live="polite">
              {resultCount !== undefined &&
                `${resultCount} ${resultCount === 1 ? itemName : plural}`}
            </span>
            {resultActions}
          </div>
        </div>
        <div className="mt-6">{children}</div>
      </section>
    </main>
  )
}
