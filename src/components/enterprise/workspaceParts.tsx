import type { ReactNode } from 'react'
import type { DocumentData } from 'firebase/firestore'
import { KindDots } from '@/components/home/HomeCard'
import { cn } from '@/components/ui'
import { Link } from '@/router/Router'

// The pieces a real workspace and the public tour share, so the tour always
// looks like the product. Nothing here reads or writes the database.

export const input = 'w-full rounded-xl border border-line bg-surface-2 p-2'
export const panel =
  'space-y-3 rounded-2xl border border-line/55 bg-surface-2 p-4'

export const textAction =
  'inline-flex min-h-11 items-center text-sm font-semibold text-fg underline underline-offset-4 hover:text-accent-fg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-fg'

export const rows =
  'divide-y divide-line/55 border-y border-line/55 empty:hidden'
export const row =
  'flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4'

/**
 * Items by team, both A to Z, with the ones that name no team last. "finance"
 * and "Finance" are one team.
 */
export function groupByTeam<T extends DocumentData>(items: T[]) {
  const teams = new Map<string, { key: string; name: string; items: T[] }>()
  const sorted = [...items].sort((a, b) =>
    String(a.name).localeCompare(String(b.name)),
  )
  for (const item of sorted) {
    const text = String(item.category ?? '').trim()
    const name = text.charAt(0).toUpperCase() + text.slice(1)
    const key = name.toLowerCase() || 'no-team'
    const team = teams.get(key) ?? { key, name: name || 'No team', items: [] }
    team.items.push(item)
    teams.set(key, team)
  }
  return [...teams.values()].sort(
    (a, b) =>
      Number(a.key === 'no-team') - Number(b.key === 'no-team') ||
      a.name.localeCompare(b.name),
  )
}

export const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

/** A big way in: plain at rest, the accent color under the pointer or focus. */
export function Door({
  to,
  title,
  icon,
  badge,
  children,
}: {
  to: string
  title: string
  icon: ReactNode
  badge?: ReactNode
  children: ReactNode
}) {
  return (
    <Link
      to={to}
      className="group flex min-h-56 flex-col justify-between gap-6 rounded-2xl border border-line bg-surface p-6 text-fg transition duration-200 hover:-translate-y-0.5 hover:bg-accent hover:text-accent-ink hover:shadow-lift focus-visible:bg-accent focus-visible:text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-fg md:min-h-96 md:p-9"
    >
      <span className="flex items-start justify-between gap-3">
        {icon}
        {badge && (
          <span className="rounded-full bg-fg px-3 py-1 text-sm font-semibold text-surface group-hover:bg-accent-ink group-hover:text-accent group-focus-visible:bg-accent-ink group-focus-visible:text-accent">
            {badge}
          </span>
        )}
      </span>
      <span className="flex flex-col gap-2">
        <span className="text-2xl font-semibold tracking-[-0.02em] md:text-4xl">
          {title}
        </span>
        <span className="text-base">{children}</span>
        <span className="text-base font-semibold underline underline-offset-4">
          Open
        </span>
      </span>
    </Link>
  )
}

export function Person({
  email,
  detail,
  waiting = false,
}: {
  email: string
  detail?: string
  waiting?: boolean
}) {
  return (
    <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-3">
      <span
        aria-hidden="true"
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-full text-base font-semibold',
          waiting ? 'bg-accent text-accent-ink' : 'bg-surface-2 text-fg',
        )}
      >
        {email.charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0">
        <span className="block text-base font-semibold break-all">{email}</span>
        {detail && <span className="text-fg-muted">{detail}</span>}
      </span>
    </div>
  )
}

type Team<T> = { key: string; name: string; items: T[] }

export function TeamButtons({
  teams,
  chosen,
  onChoose,
}: {
  teams: Team<unknown>[]
  /** The chosen team's key, or '' for all of them. */
  chosen: string
  onChoose: (key: string) => void
}) {
  if (teams.length < 2) return null
  return (
    <div role="group" aria-label="Show a team" className="flex flex-wrap gap-2">
      {[{ key: '', name: 'All teams' }, ...teams].map(({ key, name }) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === chosen}
          className={cn(
            'min-h-11 max-w-full rounded-full border border-line px-4 text-sm font-semibold break-words',
            key === chosen ? 'bg-accent text-accent-ink' : 'bg-surface text-fg',
          )}
          onClick={() => onChoose(key)}
        >
          {name}
        </button>
      ))}
    </div>
  )
}

/** The library: one heading per team with its cards underneath. */
export function TeamCards<T extends DocumentData & { id: string }>({
  teams,
  actions,
}: {
  teams: Team<T>[]
  actions: (item: T) => ReactNode
}) {
  return (
    <>
      {teams.map(({ key, name, items }) => (
        <section
          key={key}
          aria-labelledby={`team-${key}`}
          className="space-y-3 pt-4"
        >
          <h3
            id={`team-${key}`}
            className="text-xl font-semibold tracking-normal break-words"
          >
            {name}{' '}
            <span className="text-sm font-normal text-fg-muted">
              {count(items.length, 'item', 'items')}
            </span>
          </h3>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4">
            {items.map((item) => (
              <li
                className="flex min-w-0 flex-col gap-2 rounded-2xl border border-line bg-surface p-5"
                key={item.id}
              >
                <p className="flex items-center gap-2 text-fg-muted">
                  <KindDots kind={item.kind === 'skill' ? 'skill' : 'agent'} />
                  {item.kind === 'skill' ? 'Skill' : 'Agent'}
                </p>
                <h4 className="text-lg font-semibold tracking-normal break-words">
                  {item.name}
                </h4>
                <p className="line-clamp-4 text-base break-words">
                  {item.description}
                </p>
                <p className="text-xs break-words text-fg-muted">
                  {[item.creator, item.createdAt?.toDate().toLocaleDateString()]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <div className="mt-auto flex flex-wrap items-center gap-x-4 pt-2">
                  {actions(item)}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
