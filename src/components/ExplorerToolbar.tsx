import { Search, X } from 'lucide-react'
import { selectedCategories, SORT_OPTIONS, toggleCategory, type CatalogQuery } from '@/lib/catalog'
import { AGENT_CATEGORIES } from '@/types/agent'
import { cn } from './ui'

interface ExplorerToolbarProps {
  query: CatalogQuery
  onChange: (patch: Partial<CatalogQuery>) => void
  onReset: () => void
  resultCount: number
}

const fieldClass =
  'h-11 rounded-full sm:h-10 border border-line bg-surface-2 px-4 text-sm focus:border-accent-fg focus:outline-none'

export function ExplorerToolbar({ query, onChange, onReset, resultCount }: ExplorerToolbarProps) {
  const selected = selectedCategories(query.category)
  const categories = AGENT_CATEGORIES.filter(({ tag }) => selected.includes(tag))
  const isFiltered = query.keyword !== '' || selected.length > 0

  return (
    <div className="rounded-3xl bg-surface p-3 sm:p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Filter by keyword</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-muted" />
          <input
            type="search"
            value={query.keyword}
            onChange={(event) => onChange({ keyword: event.target.value })}
            placeholder="Filter by keyword, tag, or tool"
            className={cn(fieldClass, 'w-full pl-10 placeholder:text-fg-muted')}
          />
        </label>


        <div
          role="radiogroup"
          aria-label="Sort agents"
          className="flex rounded-full bg-page p-1"
        >
          {SORT_OPTIONS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={query.sort === key}
              onClick={() => onChange({ sort: key })}
              className={cn(
                'h-11 flex-1 whitespace-nowrap sm:h-8 rounded-full px-3.5 text-sm font-medium transition',
                query.sort === key ? 'bg-accent text-accent-ink' : 'text-fg-muted hover:text-fg',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-fg-muted">
        <span aria-live="polite">
          {resultCount} {resultCount === 1 ? 'agent' : 'agents'}
        </span>
        {categories.map(({ tag, label }) => (
          <button
            key={tag}
            type="button"
            onClick={() => onChange({ category: toggleCategory(selected, tag) })}
            className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-2 py-0.5 text-xs font-medium text-accent-fg"
          >
            {label}
            <X className="size-3" aria-label="Remove category filter" />
          </button>
        ))}
        {isFiltered && (
          <button
            type="button"
            onClick={onReset}
            className="ml-auto text-xs font-medium text-fg underline-offset-4 hover:underline"
          >
            Clear filters
          </button>
        )}
      </div>
    </div>
  )
}
