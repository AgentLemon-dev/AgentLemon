import { useMemo, useState } from 'react'
import { MyCouncils } from '@/components/councils/MyCouncils'
import RequireAccount from '@/components/RequireAccount'
import { MyAgents } from '@/components/me/MyAgents'
import { ProfileHeader } from '@/components/me/ProfileHeader'
import { MySaved } from '@/components/profile/MySaved'
import { SharedWithMe } from '@/components/me/SharedWithMe'
import {
  myItemsFilterHref,
  readMyItemsFilter,
  type MyItemsFilter,
} from '@/components/me/myItemsFilter'
import { FriendSkills } from '@/components/skills/FriendSkills'
import { MySkills } from '@/components/skills/MySkills'
import { primaryButton } from '@/components/studio/parts'
import { Link, useRoute } from '@/router/Router'

type ItemKind = Exclude<MyItemsFilter, 'all' | 'saved'>

type ItemCount = {
  count: number
  hasMore: boolean
  loading: boolean
}

const initialCount: ItemCount = { count: 0, hasMore: false, loading: true }

function countText(count: ItemCount) {
  if (count.loading && count.count === 0) return '…'
  return `${count.count}${count.hasMore ? '+' : ''}`
}

export default function MePage() {
  const { location, go } = useRoute()
  const selected = readMyItemsFilter(location.search)
  const [counts, setCounts] = useState<Record<ItemKind, ItemCount>>({
    agents: initialCount,
    skills: initialCount,
    councils: initialCount,
  })

  // One stable callback per kind. A new function on every render re-ran each
  // list's count effect, which set state again: an endless render loop that
  // kept a CPU core busy for as long as this page was open.
  const onCount = useMemo(() => {
    const make =
      (kind: ItemKind) => (count: number, hasMore: boolean, loading: boolean) =>
        setCounts((current) => {
          const was = current[kind]
          if (
            was.count === count &&
            was.hasMore === hasMore &&
            was.loading === loading
          )
            return current
          return { ...current, [kind]: { count, hasMore, loading } }
        })
    return {
      agents: make('agents'),
      skills: make('skills'),
      councils: make('councils'),
    }
  }, [])

  const [savedCount, setSavedCount] = useState<number | null>(null)

  const allCount: ItemCount = {
    count: counts.agents.count + counts.skills.count + counts.councils.count,
    hasMore:
      counts.agents.hasMore || counts.skills.hasMore || counts.councils.hasMore,
    loading:
      counts.agents.loading || counts.skills.loading || counts.councils.loading,
  }

  const filters: { value: MyItemsFilter; label: string; count: ItemCount }[] = [
    { value: 'all', label: 'All', count: allCount },
    { value: 'agents', label: 'Agents', count: counts.agents },
    { value: 'skills', label: 'Skills', count: counts.skills },
    { value: 'councils', label: 'Councils', count: counts.councils },
    {
      value: 'saved',
      label: 'Bookmarks',
      count: {
        count: savedCount ?? 0,
        hasMore: false,
        loading: savedCount === null,
      },
    },
  ]

  function show(kind: MyItemsFilter) {
    go(myItemsFilterHref(kind))
  }

  return (
    <RequireAccount
      title="Profile"
      purpose="Sign in to see your profile, the agents, skills, and councils you publish, and the ones friends share with you."
      reason="Sign in to see your agents, skills, and councils."
    >
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-10 sm:px-6 sm:pt-14">
        <ProfileHeader
          itemCounts={[
            {
              label: 'agents',
              value:
                counts.agents.loading && counts.agents.count === 0
                  ? null
                  : counts.agents.count,
              more: counts.agents.hasMore,
            },
            {
              label: 'skills',
              value:
                counts.skills.loading && counts.skills.count === 0
                  ? null
                  : counts.skills.count,
              more: counts.skills.hasMore,
            },
            {
              label: 'councils',
              value:
                counts.councils.loading && counts.councils.count === 0
                  ? null
                  : counts.councils.count,
              more: counts.councils.hasMore,
            },
          ]}
        />

        <div className="pf-hand">
          <h2 id="my-items" className="mt-10 text-fg text-4xl font-normal">
            My items
          </h2>
          <p className="mt-2 max-w-2xl text-fg-muted">
            Your copies of agents, skills, and councils live here.{' '}
            <strong className="font-medium text-fg">Bookmarks</strong> are links
            to other people’s public items, and they update when the author
            does.{' '}
            <Link
              to="/stacks"
              className="font-medium text-accent-fg underline-offset-4 hover:underline"
            >
              See which AI covers each one in Stacks
            </Link>
            .
          </p>

          <nav
            aria-label="Filter my items"
            data-r="card"
            className="mt-6 flex gap-1.5 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5"
          >
            {filters.map(({ value, label, count }) => {
              const active = selected === value
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => show(value)}
                  data-r="control"
                  className={`inline-flex min-h-11 items-center gap-2 whitespace-nowrap px-4 text-xl transition-colors ${
                    active
                      ? 'bg-accent text-accent-ink'
                      : 'text-fg-muted hover:bg-surface-2 hover:text-fg'
                  }`}
                >
                  {label}
                  <span className="text-sm font-normal opacity-70">
                    {countText(count)}
                  </span>
                </button>
              )
            })}
          </nav>

          <div className="pf-cards mt-8 space-y-8">
            <section
              aria-labelledby="me-agents"
              hidden={selected !== 'all' && selected !== 'agents'}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="me-agents"
                  className="text-lg text-fg text-2xl font-semibold"
                >
                  Agents you made
                </h2>
                <Link to="/studio" className={primaryButton}>
                  New agent
                </Link>
              </div>
              <MyAgents onCount={onCount.agents} />
            </section>

            <section
              aria-labelledby="me-skills"
              hidden={selected !== 'all' && selected !== 'skills'}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="me-skills"
                  className="text-lg text-fg text-2xl font-semibold"
                >
                  Skills you made
                </h2>
                <Link to="/skills/new" className={primaryButton}>
                  New skill
                </Link>
              </div>
              <MySkills onCount={onCount.skills} />
            </section>

            <section
              aria-labelledby="me-councils"
              hidden={selected !== 'all' && selected !== 'councils'}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="me-councils"
                  className="text-lg text-fg text-2xl font-semibold"
                >
                  Your councils
                </h2>
                <Link to="/councils" className={primaryButton}>
                  Browse councils
                </Link>
              </div>
              <MyCouncils onCount={onCount.councils} />
            </section>

            <section
              aria-labelledby="me-saved"
              hidden={selected !== 'saved'}
              className="space-y-3"
            >
              <h2 id="me-saved" className="text-2xl font-semibold text-fg">
                Bookmarks
              </h2>
              <p className="text-fg-muted">
                Links to other people’s public items. A bookmark follows the
                author’s updates. To keep your own copy, press Save on the item
                instead. The setting below decides who sees this tab on your
                profile.
              </p>
              <MySaved onCount={setSavedCount} />
            </section>

            <section
              aria-labelledby="me-shared"
              className="space-y-3"
              hidden={selected !== 'all'}
            >
              <h2
                id="me-shared"
                className="text-lg text-fg text-2xl font-semibold"
              >
                Shared with me
              </h2>
              <p className="text-fg-muted">
                Agents, skills, and councils your friends share with friends.
                Open a friend to see theirs.
              </p>
              <SharedWithMe
                friendExtra={(uid, name) => (
                  <>
                    <FriendSkills uid={uid} name={name} />
                    <MyCouncils key={uid} owner={uid} />
                  </>
                )}
              />
            </section>
          </div>
        </div>
      </main>
    </RequireAccount>
  )
}
