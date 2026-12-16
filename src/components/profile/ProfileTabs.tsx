import type { KeyboardEvent } from 'react'
import { cn } from '@/components/ui'
import type { HeroCount } from './ProfileHero'

export interface ProfileTab<T extends string> {
  id: T
  label: string
  count?: HeroCount
}

/** Instagram-style tabs under the header. Arrow keys move between them. */
export function ProfileTabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string
  tabs: ProfileTab<T>[]
  value: T
  onChange: (id: T) => void
}) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((tab) => tab.id === value)
    const step =
      event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = tabs[(index + step + tabs.length) % tabs.length]
    onChange(next.id)
    document.getElementById(`profile-tab-${next.id}`)?.focus()
  }
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      data-r="card"
      className="pf-hand flex gap-1.5 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5"
    >
      {tabs.map((tab) => {
        const active = tab.id === value
        return (
          <button
            key={tab.id}
            id={`profile-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls="profile-panel"
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.id)}
            data-r="control"
            className={cn(
              'inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap px-4 text-xl transition-colors focus-visible:outline-2 focus-visible:outline-accent-fg sm:flex-none sm:px-6',
              active
                ? 'bg-accent text-accent-ink'
                : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
            )}
          >
            {tab.label}
            {tab.count && tab.count.value !== null && (
              <span className="text-sm font-normal opacity-70">
                {tab.count.value}
                {tab.count.more ? '+' : ''}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
