import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BlockedAgentDialog } from '@/components/blocks/BlockedAgentDialog'
import { useWithoutBlocked } from '@/lib/blockedUsers'
import { AgentGrid } from '@/components/AgentGrid'
import { AgentDetailModal } from '@/components/detail/AgentDetailModal'
import { ExplorerToolbar } from '@/components/ExplorerToolbar'
import { CategoryPills } from '@/components/CategoryPills'
import { Reveal } from '@/components/Reveal'
import { cn, primaryButtonClass } from '@/components/ui'
import { agentRepository } from '@/lib/agentRepository'
import { DEFAULT_QUERY, queryAgents, type CatalogQuery } from '@/lib/catalog'
import { RemovedAgentDialog } from '@/components/blocks/RemovedAgentDialog'
import { currentAgent, useCurrentItem } from '@/lib/currentItem'
import { useLiveDelta } from '@/lib/liveCatalog'
import { usePulled, withoutKeys } from '@/lib/pulledList'
import { mergeLive } from '@/lib/liveMerge'
import { applyItemSeo } from '@/lib/seoTags'
import { Link, canCloseAgentWithBack, useRoute } from '@/router/Router'
import { agentIdAt } from '@/router/routes'
import { AGENT_CATEGORIES, type AgentManifest } from '@/types/agent'

const AGENT_PARAM = 'agent'
const CATEGORY_PARAM = 'category'
/** Enough cards to fill the screen behind an open card. */
const CARDS_BEHIND = 6

/** The hero's category links arrive as `?category=<tag>`. Unknown tags are ignored. */
function readCategoryParam(): CatalogQuery['category'] {
  const tag = new URLSearchParams(window.location.search).get(CATEGORY_PARAM)
  return AGENT_CATEGORIES.find((category) => category.tag === tag)?.tag ?? null
}

/** The agent's own address: `/agents/<id>`, with any filters kept as they are. */
export function agentOpenUrl(href: string, id: string): string {
  const url = new URL(href)
  url.pathname = `/agents/${encodeURIComponent(id)}`
  url.searchParams.delete(AGENT_PARAM)
  return url.href
}

/**
 * The catalog address with the card closed: `/agents`, filters and hash kept.
 * Handles the older `?agent=<id>` form too. Null when no card is open.
 */
export function agentCloseUrl(href: string): string | null {
  const url = new URL(href)
  const open = /^\/agents\/[^/]+\/?$/.test(url.pathname)
  if (!open && !url.searchParams.has(AGENT_PARAM)) return null
  if (open) url.pathname = '/agents'
  url.searchParams.delete(AGENT_PARAM)
  return url.href
}

// Kept for the session so returning to the page shows the catalog at once.
let cachedAgents: AgentManifest[] | null = null
let cachedQuery: CatalogQuery = DEFAULT_QUERY

/**
 * The agent catalog: keyword filter, category pills, sort,
 * the cards, and the detail view. Reads `catalog.json` only (invariant 3).
 * `/agents/<id>` opens one agent's card over the catalog; the older
 * `/agents?agent=<id>` and `/?agent=<id>` redirect there.
 */
export default function AgentsPage() {
  const [loaded, setAgents] = useState<AgentManifest[]>(
    () => cachedAgents ?? [],
  )
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(() =>
    cachedAgents ? 'ready' : 'loading',
  )
  const [query, setQuery] = useState<CatalogQuery>(() => {
    const category = readCategoryParam()
    return category ? { ...cachedQuery, category } : cachedQuery
  })
  const { location, go } = useRoute()
  const openId = agentIdAt(location.pathname, location.search)
  const closing = useRef(false)

  const patchQuery = useCallback((patch: Partial<CatalogQuery>) => {
    setQuery((current) => {
      cachedQuery = { ...current, ...patch }
      return cachedQuery
    })
  }, [])
  const resetQuery = useCallback(
    () => patchQuery({ ...DEFAULT_QUERY, sort: cachedQuery.sort }),
    [patchQuery],
  )

  useEffect(() => {
    let cancelled = false
    agentRepository
      .listAgents()
      .then((list) => {
        cachedAgents = list
        if (cancelled) return
        setAgents(list)
        setStatus('ready')
      })
      .catch(() => !cancelled && setStatus('error'))
    return () => {
      cancelled = true
    }
  }, [])

  const openAgent = useCallback(
    (agent: AgentManifest) => {
      const previousId = agentIdAt(
        window.location.pathname,
        window.location.search,
      )
      if (previousId === agent.id) return

      const replace = previousId !== null
      go(agentOpenUrl(window.location.href, agent.id), { replace })
      void agentRepository.recordView(agent.id).catch(() => {})
    },
    [go],
  )

  const closeAgent = useCallback(() => {
    if (closing.current) return
    const closeInPlace = () => {
      closing.current = false
      const url = agentCloseUrl(window.location.href)
      if (url) go(url, { replace: true })
    }
    if (!canCloseAgentWithBack(window.history.state)) {
      closeInPlace()
      return
    }

    closing.current = true
    // A previous entry can be replaced after this modal was opened.
    window.addEventListener('popstate', closeInPlace, { once: true })
    // If Back does nothing (no entry to return to, or the browser skipped
    // it), no popstate ever comes. Without this the guard above stayed set
    // and every later X click did nothing until a reload.
    window.setTimeout(() => {
      if (!closing.current) return
      window.removeEventListener('popstate', closeInPlace)
      closeInPlace()
    }, 400)
    window.history.back()
  }, [go])

  const live = useLiveDelta(status === 'ready')
  const pulled = usePulled()
  const listed = useMemo(() => mergeLive(loaded, live?.agents), [loaded, live])
  // A link to an agent published moments ago: the kept list may not have it.
  const current = useCurrentItem(
    status === 'ready' &&
      live !== null &&
      openId &&
      !listed.some((agent) => agent.id === openId)
      ? openId
      : null,
    currentAgent,
  )
  const allAgents = useMemo(
    () =>
      withoutKeys(
        pulled,
        'agent',
        current.item ? [...listed, current.item] : listed,
      ),
    [listed, current.item, pulled],
  )
  // Filtered after the live items are added, so those are hidden too.
  const withoutBlocked = useWithoutBlocked()
  const agents = useMemo(
    () => withoutBlocked(allAgents, (agent) => agent.author),
    [allAgents, withoutBlocked],
  )
  const visible = useMemo(() => queryAgents(agents, query), [agents, query])
  const openedAgent = useMemo(
    () => allAgents.find((agent) => agent.id === openId) ?? null,
    [allAgents, openId],
  )

  // Arriving straight at one agent's address, only the cards that can show
  // around it are drawn until it is closed. With the whole list behind every
  // card, Google read those pages as copies of each other.
  const [landedOn, setLandedOn] = useState(openId)
  if (landedOn && landedOn !== openId) setLandedOn(null)
  const behind = landedOn ? visible.slice(0, CARDS_BEHIND) : visible

  // Keep the title and description search engines were given for this agent.
  const openedId = openedAgent?.id
  const openedName = openedAgent?.name
  useEffect(
    () =>
      openedId && openedName
        ? applyItemSeo('agent', openedId, openedName)
        : undefined,
    [openedId, openedName],
  )

  return (
    <>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-10 sm:px-6 sm:pt-14">
        <Reveal as="section">
          <h1
            tabIndex={-1}
            className="mb-2 outline-none text-4xl font-semibold tracking-[-0.02em]"
          >
            Explore agents
          </h1>
          <p className="mb-6 max-w-2xl text-fg-muted">
            Discover AI assistants designed to perform specific jobs, from
            financial analysis to marketing and research.
            {agents.length > 0 && ` ${agents.length} available.`}
          </p>
          <Link to="/studio" className={cn(primaryButtonClass, 'mb-6')}>
            Create your own agent
          </Link>
          <CategoryPills
            category={query.category}
            onChange={(category) => patchQuery({ category })}
          />
          <ExplorerToolbar
            query={query}
            onChange={patchQuery}
            onReset={resetQuery}
            resultCount={visible.length}
          />
          <div className="mt-6">
            <AgentGrid
              agents={behind}
              status={status}
              onOpen={openAgent}
              onReset={resetQuery}
            />
          </div>
        </Reveal>
      </main>

      {openId && pulled.has(`agent:${openId}`) && (
        <RemovedAgentDialog onClose={closeAgent} />
      )}
      {openedAgent && !agents.includes(openedAgent) && (
        <BlockedAgentDialog agent={openedAgent} onClose={closeAgent} />
      )}
      {openedAgent && agents.includes(openedAgent) && (
        <AgentDetailModal
          key={openedAgent.id}
          agent={openedAgent}
          onClose={closeAgent}
        />
      )}
    </>
  )
}
