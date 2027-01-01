import { Search, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useRoute } from '@/router/Router'
import type { RouteName } from '@/router/routes'
import { cn } from '../ui'

const INLINE_ROUTES: readonly RouteName[] = ['home', 'skills', 'agents']

/**
 * The site-wide search field. Enter opens `/search?q=...`, which reads the
 * public catalog files only. From md up it is a field near the right end of
 * the top bar, narrower where the tabs need the room; on a phone it is an
 * icon that expands to cover the bar.
 */
export function NavSearch() {
  const { route, location, go } = useRoute()
  const onSearchPage = route.name === 'search'
  const urlQuery = onSearchPage
    ? (new URLSearchParams(location.search).get('q') ?? '')
    : ''
  const [value, setValue] = useState(urlQuery)
  const [expanded, setExpanded] = useState(false)
  // On Home, Skills and Agents a phone shows the search box itself, on its own
  // row under the logo, instead of an icon (README section 4, 2026-12-17).
  const inlineOnPhone = INLINE_ROUTES.includes(route.name)
  const inputRef = useRef<HTMLInputElement>(null)
  const iconRef = useRef<HTMLButtonElement>(null)

  // Keep the field in step with the address bar: back and forward, a link to
  // another query, and leaving the search page (which clears it).
  useEffect(() => {
    setValue(urlQuery)
  }, [urlQuery, onSearchPage])

  useEffect(() => {
    if (expanded) inputRef.current?.focus()
  }, [expanded])

  function collapse(restoreFocus: boolean) {
    setExpanded(false)
    if (restoreFocus) iconRef.current?.focus()
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    const q = value.trim()
    if (!q) {
      inputRef.current?.focus()
      return
    }
    go(`/search?q=${encodeURIComponent(q)}`)
    // The router moves focus to the results heading.
    setExpanded(false)
  }

  return (
    <>
      <button
        ref={iconRef}
        type="button"
        aria-label="Search AgentLemon"
        aria-expanded={expanded}
        onClick={() => setExpanded(true)}
        className={cn(
          'ml-auto inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-fg transition hover:bg-surface-2 md:hidden',
          inlineOnPhone && 'max-md:hidden',
        )}
      >
        <Search className="size-5" aria-hidden="true" />
      </button>

      <form
        role="search"
        onSubmit={onSubmit}
        className={
          expanded && !inlineOnPhone
            ? 'absolute inset-0 z-10 flex items-center gap-2 bg-page px-4 sm:px-6 md:static md:z-auto md:ml-auto md:min-w-18 md:flex-[0_1_18rem] md:bg-transparent md:p-0 lg:min-w-24'
            : cn(
                'md:ml-auto md:block md:min-w-18 md:flex-[0_1_18rem] lg:min-w-24',
                inlineOnPhone ? 'min-w-0 flex-1 md:flex-[0_1_18rem]' : 'hidden',
              )
        }
      >
        <label className="relative block min-w-0 flex-1">
          <span className="sr-only">Search AgentLemon</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fg-muted md:max-lg:left-1.5 md:max-lg:size-3.5"
          />
          <input
            ref={inputRef}
            type="search"
            name="q"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && expanded) {
                event.stopPropagation()
                collapse(true)
              }
            }}
            placeholder="Search"
            autoComplete="off"
            enterKeyHint="search"
            data-r="control"
            className="h-10 w-full rounded-full border border-transparent bg-surface-2 pl-10 pr-4 text-sm text-fg placeholder:text-fg-muted focus:border-accent-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg md:max-lg:pl-6 md:max-lg:pr-1 md:max-lg:text-xs"
          />
        </label>
        {expanded && !inlineOnPhone && (
          <button
            type="button"
            aria-label="Close search"
            onClick={() => collapse(true)}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-fg transition hover:bg-surface-2 md:hidden"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        )}
      </form>
    </>
  )
}
