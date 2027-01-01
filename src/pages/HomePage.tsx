import { useEffect, useMemo, useState } from 'react'
import { Hero } from '@/components/Hero'
import type { HelixStage } from '@/components/home/HelixScene'
import { KindDots } from '@/components/home/HomeCard'
import { FeaturedSection } from '@/components/home/FeaturedSection'
import { HomeSectionHeading, homeWrap } from '@/components/home/HomeSection'
import { TrendingSection } from '@/components/home/TrendingSection'
import { ArrowIcon } from '@/components/ui'
import { useWithoutBlocked } from '@/lib/blockedUsers'
import { useWithoutPulled } from '@/lib/pulledList'
import { loadFeatured } from '@/lib/featured'
import { trendingFrom, type HomeSources } from '@/lib/homeFeed'
import type { HomeItemKind } from '@/lib/homeFeed'
import { Link } from '@/router/Router'

// Kept for the session so returning to the home page shows everything at once.
let cached: HomeSources | null = null

/**
 * Reads the three public files after first paint. The loader (and the schema
 * code it needs) is its own chunk. Static files only: zero Firestore reads
 * (invariant 3).
 */
function useHomeSources(): HomeSources | null {
  const [sources, setSources] = useState<HomeSources | null>(cached)
  useEffect(() => {
    if (cached) return
    let cancelled = false
    import('@/lib/homeData')
      .then((module) => module.loadHomeSources())
      .then((loaded) => {
        cached = loaded
        if (!cancelled) setSources(loaded)
      })
      .catch(() => {
        // Without the files the page shows the hero and the buttons only.
        if (!cancelled) setSources({ agents: [], skills: [], councils: [] })
      })
    return () => {
      cancelled = true
    }
  }, [])
  return sources
}

const HELIX_STAGES: readonly HelixStage[] = ['loose', 'pairing', 'council']

/**
 * Development only: `?helix=loose|pairing|council` freezes the helix for
 * screenshots. Production builds drop this and always use hover.
 */
function devHelixStage(): HelixStage | undefined {
  if (!import.meta.env?.DEV || typeof location === 'undefined') return undefined
  const value = new URLSearchParams(location.search).get('helix')
  return HELIX_STAGES.find((stage) => stage === value)
}

const EXPLORE: readonly { kind: HomeItemKind; label: string; to: string }[] = [
  { kind: 'agent', label: 'Explore Agents', to: '/agents' },
  { kind: 'skill', label: 'Explore Skills', to: '/skills' },
  { kind: 'council', label: 'Explore Councils', to: '/councils' },
]

/** "Explore the registry." and its three pill links. */
function ExplorePanel() {
  return (
    <section
      aria-labelledby="home-explore"
      className={`${homeWrap} py-8 min-[761px]:py-12`}
    >
      <div className="flex flex-col gap-6 rounded-[32px] border border-line/55 bg-surface px-5 py-6 min-[761px]:p-10 min-[1600px]:rounded-3xl">
        <div className="flex flex-col gap-2">
          <HomeSectionHeading
            id="home-explore"
            title="Explore the registry."
            eyebrow="Explore"
            eyebrowFirst
          />
          <p className="text-fg-muted">
            Every council is built from agents and skills. Start with one piece,
            or take the whole strand.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {EXPLORE.map(({ kind, label, to }) => (
            <Link
              key={to}
              to={to}
              className="home-pill group/btn flex h-[52px] flex-[1_1_220px] items-center gap-3 rounded-full bg-surface-2 pr-5 pl-[18px] text-[15px] font-semibold text-fg min-[1600px]:h-13 min-[1600px]:basis-55 min-[1600px]:pl-[1.125rem] min-[1600px]:text-[0.9375rem]"
            >
              <KindDots kind={kind} large />
              {label}
              <span className="ml-auto flex">
                <ArrowIcon />
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}

/**
 * The landing page, top to bottom: the hero with the helix behind it, the
 * Explore panel, weekly picks, then Trending. Categories live on /agents.
 */
export function HomePage() {
  const sources = useHomeSources()
  const [featured, setFeatured] =
    useState<Awaited<ReturnType<typeof loadFeatured>>>(null)
  useEffect(() => {
    const controller = new AbortController()
    void loadFeatured(controller.signal).then((result) => {
      if (!controller.signal.aborted) setFeatured(result)
    })
    return () => controller.abort()
  }, [])
  const withoutBlocked = useWithoutBlocked()
  const withoutPulled = useWithoutPulled()
  const trending = useMemo(
    () =>
      sources
        ? trendingFrom({
            agents: withoutPulled(
              'agent',
              withoutBlocked(sources.agents, (item) => item.author),
            ),
            skills: withoutPulled(
              'skill',
              withoutBlocked(sources.skills, (item) => item.author),
            ),
            councils: withoutPulled(
              'council',
              withoutBlocked(sources.councils, (item) => item.author),
            ),
          })
        : null,
    [sources, withoutBlocked, withoutPulled],
  )
  const [helixStage] = useState(devHelixStage)

  return (
    <main className="relative flex-1 overflow-x-clip">
      <Hero helixStage={helixStage} />
      <ExplorePanel />
      <FeaturedSection
        featured={
          featured && {
            ...featured,
            items: featured.items.filter(
              (item) => withoutPulled(item.kind, [item]).length > 0,
            ),
          }
        }
      />
      <TrendingSection items={trending} />
    </main>
  )
}
