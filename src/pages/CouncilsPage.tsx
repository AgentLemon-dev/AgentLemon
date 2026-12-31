import { SearchX, TriangleAlert, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { CatalogCard } from '@/components/catalog/CatalogCard'
import {
  CatalogPage,
  catalogGridClass,
  catalogMessageClass,
} from '@/components/catalog/CatalogPage'
import { NewCouncilButton } from '@/components/councils/NewCouncilButton'
import { AuthorTag, cn, primaryButtonClass } from '@/components/ui'
import { useWithoutBlocked } from '@/lib/blockedUsers'
import { useWithoutPulled } from '@/lib/pulledList'
import { catalogComparators, type CatalogSort } from '@/lib/catalogSort'
import { useLiveCouncils } from '@/lib/liveCouncils'
import { mergeLive } from '@/lib/liveMerge'
import { queryCouncils } from '@/lib/councilSearch'
import { publicCouncils } from '@/services/councilPublic'
import type { CouncilIndexEntry } from '@/types/council'

let cachedEntries: CouncilIndexEntry[] | null = null
let cachedSearch = ''
let cachedSort: CatalogSort = 'newest'

export default function CouncilsPage() {
  const [entries, setEntries] = useState<CouncilIndexEntry[] | null>(
    cachedEntries,
  )
  const [error, setError] = useState(false)
  const [search, setSearch] = useState(cachedSearch)
  const [sort, setSort] = useState(cachedSort)
  useEffect(() => {
    let active = true
    publicCouncils
      .list()
      .then((items) => {
        cachedEntries = items
        if (active) setEntries(items)
      })
      .catch(() => {
        if (active) setError(true)
      })
    return () => {
      active = false
    }
  }, [])
  const live = useLiveCouncils(entries !== null)
  const all = useMemo(
    () => entries && mergeLive(entries, live),
    [entries, live],
  )
  const withoutBlocked = useWithoutBlocked()
  const withoutPulled = useWithoutPulled()
  const visible = useMemo(
    () =>
      all &&
      queryCouncils(
        withoutPulled(
          'council',
          withoutBlocked(all, (c) => c.author),
        ),
        search,
      ).sort(catalogComparators[sort]),
    [all, search, sort, withoutBlocked, withoutPulled],
  )

  function updateSearch(keyword: string) {
    cachedSearch = keyword
    setSearch(keyword)
  }

  return (
    <CatalogPage
      title="Councils"
      description="Discover teams of AI agents and skills that work together on complex tasks."
      action={<NewCouncilButton label="Build a council" />}
      itemName="council"
      search={search}
      searchPlaceholder="Search councils, tags, or members"
      onSearch={updateSearch}
      sort={sort}
      onSort={(value) => {
        cachedSort = value
        setSort(value)
      }}
      resultCount={visible?.length}
    >
      {error ? (
        <div role="alert" className={catalogMessageClass}>
          <TriangleAlert
            className="mx-auto size-8 text-fg-muted"
            aria-hidden="true"
          />
          <p className="mt-3 font-medium">
            Could not load public councils. Reload to try again.
          </p>
        </div>
      ) : !visible ? (
        <p role="status">Loading councils…</p>
      ) : all?.length === 0 ? (
        <p className={catalogMessageClass}>No public councils yet.</p>
      ) : visible.length === 0 ? (
        <div className={catalogMessageClass}>
          <SearchX
            className="mx-auto size-8 text-fg-muted"
            aria-hidden="true"
          />
          <p className="mt-3 font-medium">No councils match your search.</p>
          <button
            type="button"
            onClick={() => updateSearch('')}
            className={cn(primaryButtonClass, 'mt-4')}
          >
            Clear search
          </button>
        </div>
      ) : (
        <ul className={catalogGridClass}>
          {visible.map((council) => (
            <li key={council.id}>
              <CatalogCard
                kind="council"
                item={council}
                footer={
                  <>
                    <AuthorTag author={council.author} />
                    <span className="inline-flex shrink-0 items-center gap-1">
                      <Users className="size-3.5" aria-hidden="true" />
                      {council.member_count} members
                    </span>
                  </>
                }
              />
            </li>
          ))}
        </ul>
      )}
    </CatalogPage>
  )
}
