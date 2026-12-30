import { SearchX, TriangleAlert, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  CatalogPage,
  catalogFieldClass,
  catalogGridClass,
  catalogMessageClass,
} from '@/components/catalog/CatalogPage'
import { primaryButton } from '@/components/studio/parts'
import { SkillCard } from '@/components/skills/SkillCard'
import { cn, primaryButtonClass } from '@/components/ui'
import { useWithoutBlocked } from '@/lib/blockedUsers'
import {
  DEFAULT_SKILL_QUERY,
  querySkills,
  skillCategories,
  skillRepository,
  tagLabel as formatTag,
  type SkillIndexResult,
  type SkillQuery,
} from '@/lib/skillRepository'
import { useLiveDelta } from '@/lib/liveCatalog'
import { mergeLive } from '@/lib/liveMerge'
import { useWithoutPulled } from '@/lib/pulledList'
import { Link } from '@/router/Router'

// Kept for the session, so returning to the page shows the list at once.
let cachedIndex: SkillIndexResult | null = null
let cachedQuery: SkillQuery = DEFAULT_SKILL_QUERY

/**
 * Public skills from the static skills.json, plus the few approved since the
 * last rebuild (a small live query after first paint).
 */
export default function SkillsPage() {
  const [index, setIndex] = useState<SkillIndexResult | null>(cachedIndex)
  const [query, setQuery] = useState<SkillQuery>(cachedQuery)

  useEffect(() => {
    let active = true
    skillRepository.listSkills().then((result) => {
      if (result.state !== 'error') cachedIndex = result
      if (active) setIndex(result)
    })
    return () => {
      active = false
    }
  }, [])

  function patch(change: Partial<SkillQuery>) {
    setQuery((current) => {
      cachedQuery = { ...current, ...change }
      return cachedQuery
    })
  }
  const reset = () => patch({ keyword: '', tags: [] })

  const live = useLiveDelta(index?.state === 'ready')
  const withoutBlocked = useWithoutBlocked()
  const withoutPulled = useWithoutPulled()
  const listed = useMemo(
    () => (index ? mergeLive(index.skills, live?.skills) : []),
    [index, live],
  )
  // Filtered after the live items are added, so those are hidden too.
  const skills = useMemo(
    () =>
      withoutPulled(
        'skill',
        withoutBlocked(listed, (s) => s.author),
      ),
    [listed, withoutBlocked, withoutPulled],
  )
  const visible = useMemo(
    () => (index ? querySkills(skills, query) : []),
    [index, skills, query],
  )
  const filtered = query.keyword !== '' || query.tags.length > 0
  const categories = useMemo(
    () => (index ? skillCategories(skills) : []),
    [index, skills],
  )

  return (
    <CatalogPage
      title="Skills"
      description="Discover skills that teach your AI how to complete specific tasks, from analyzing spreadsheets to writing emails."
      action={
        <Link to="/skills/new" className={primaryButton}>
          Upload a skill
        </Link>
      }
      itemName="skill"
      search={query.keyword}
      searchPlaceholder="Search skills, tags, authors, files"
      onSearch={(keyword) => patch({ keyword })}
      sort={query.sort}
      onSort={(sort) => patch({ sort })}
      resultCount={visible.length}
      filters={
        <label className="flex items-center gap-2 text-sm text-fg-muted">
          <span className="shrink-0">Category</span>
          <select
            value=""
            onChange={(e) => {
              const tag = e.target.value
              if (tag && !query.tags.includes(tag))
                patch({ tags: [...query.tags, tag] })
            }}
            className={cn(catalogFieldClass, 'w-full lg:w-40')}
          >
            <option value="">
              {query.tags.length > 0 ? 'Add a category' : 'All categories'}
            </option>
            {categories
              .filter((c) => !query.tags.includes(c.tag))
              .map(({ tag, label, count }) => (
                <option key={tag} value={tag}>
                  {label} ({count})
                </option>
              ))}
          </select>
        </label>
      }
      resultActions={
        <>
          {query.tags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() =>
                patch({ tags: query.tags.filter((t) => t !== tag) })
              }
              aria-label={`Remove ${formatTag(tag)} filter`}
              className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-accent-fg"
            >
              {formatTag(tag)}
              <X className="size-3" aria-hidden="true" />
            </button>
          ))}
          {filtered && (
            <button
              type="button"
              onClick={reset}
              className="ml-auto text-xs font-medium text-fg underline-offset-4 hover:underline"
            >
              Clear filters
            </button>
          )}
        </>
      }
    >
      {!index ? (
        <div
          className={catalogGridClass}
          aria-busy="true"
          aria-label="Loading skills"
        >
          {Array.from({ length: 3 }, (_, i) => (
            <div
              key={i}
              className="h-56 animate-pulse rounded-3xl bg-surface"
            />
          ))}
        </div>
      ) : index.state === 'error' ? (
        <div role="alert" className={catalogMessageClass}>
          <TriangleAlert className="mx-auto size-8 text-fg-muted" />
          <p className="mt-3 font-medium">The skills list failed to load.</p>
          <p className="mt-1 text-sm text-fg-muted">
            Check your connection and reload the page.
          </p>
        </div>
      ) : listed.length === 0 ? (
        <div className={catalogMessageClass}>
          <p className="font-medium">No public skills yet.</p>
          <p className="mt-1 text-sm text-fg-muted">
            Approved public skills appear here within about an hour.
          </p>
          <Link to="/skills/new" className={cn(primaryButton, 'mt-4')}>
            Upload the first one
          </Link>
        </div>
      ) : visible.length === 0 ? (
        <div className={catalogMessageClass}>
          <SearchX className="mx-auto size-8 text-fg-muted" />
          <p className="mt-3 font-medium">No skills match these filters.</p>
          <button
            type="button"
            onClick={reset}
            className={cn(primaryButtonClass, 'mt-4')}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <ul className={catalogGridClass}>
          {visible.map((skill) => (
            <li key={skill.id}>
              <SkillCard skill={skill} />
            </li>
          ))}
        </ul>
      )}
    </CatalogPage>
  )
}
