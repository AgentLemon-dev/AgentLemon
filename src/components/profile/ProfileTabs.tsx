import type { KeyboardEvent } from 'react'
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
      className="flex gap-2 overflow-x-auto px-2 pb-4 pt-2 sm:gap-4 sm:px-5"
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
            className="pf-tab pf-rough pf-hand pf-pill inline-flex min-h-11 items-center gap-2 whitespace-nowrap px-5 text-xl transition-colors focus-visible:outline-2 focus-visible:outline-accent-fg"
          >
            {tab.label}
            {tab.count && tab.count.value !== null && (
              <span className="text-sm font-normal text-fg-muted">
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
