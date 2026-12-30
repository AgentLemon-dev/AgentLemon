import {
  Bot,
  Home,
  Layers,
  LogIn,
  Menu,
  Orbit,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { Link, useRoute } from '@/router/Router'
import type { RouteName } from '@/router/routes'
import { cn } from '../ui'

/** The More tab dispatches this; the account control opens its sidebar. */
export const OPEN_MENU_EVENT = 'agentlemon:open-menu'

interface Tab {
  id: string
  label: string
  icon: LucideIcon
  /** A link, or (for More and Sign in) an action. */
  to?: string
  onPress?: () => void
  routes?: readonly RouteName[]
}

const tabClass =
  'flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 pb-1 pt-1.5 text-[11px] font-medium transition focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent-fg'

/**
 * The phone's bottom tab bar (below md; README section 4, 2026-12-17). Home,
 * Skills, Agents, Stacks and Profile, and a More tab that opens the same
 * sidebar the menu icon used to: Academy, Councils, Rooms, Enterprise,
 * Settings and the rest. Signed out, Stacks and Profile give way to a Sign in
 * tab, so nobody has to find a hidden menu to get in.
 */
export function BottomTabs() {
  const { status, openSignIn } = useAuth()
  const { route } = useRoute()
  if (status === 'restoring') return null
  const signedIn = status === 'signed-in'

  const more: Tab = {
    id: 'more',
    label: 'More',
    icon: Menu,
    onPress: () => window.dispatchEvent(new Event(OPEN_MENU_EVENT)),
    routes: [
      'academy',
      'councils',
      'council',
      'council-member',
      'rooms',
      'room',
      'enterprise',
      'settings',
    ],
  }
  const tabs: Tab[] = [
    { id: 'home', label: 'Home', icon: Home, to: '/', routes: ['home'] },
    {
      id: 'skills',
      label: 'Skills',
      icon: Layers,
      to: '/skills',
      routes: ['skills', 'skill'],
    },
    {
      id: 'agents',
      label: 'Agents',
      icon: Bot,
      to: '/agents',
      routes: ['agents'],
    },
    ...(signedIn
      ? [
          {
            id: 'stacks',
            label: 'Stacks',
            icon: Orbit,
            to: '/stacks',
            routes: ['stacks', 'stack-settings'],
          } satisfies Tab,
          {
            id: 'profile',
            label: 'Profile',
            icon: UserRound,
            to: '/me',
            routes: ['me'],
          } satisfies Tab,
        ]
      : [
          {
            id: 'sign-in',
            label: 'Sign in',
            icon: LogIn,
            onPress: () => openSignIn(),
          } satisfies Tab,
        ]),
    more,
  ]

  return (
    <nav
      aria-label="Main"
      data-bottom-tabs
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-page px-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden"
    >
      <ul className="mx-auto flex max-w-xl">
        {tabs.map(({ id, label, icon: Icon, to, onPress, routes }) => {
          const current = routes?.includes(route.name) ?? false
          const inner = (
            <>
              <span
                className={cn(
                  'grid h-7 w-12 max-w-full place-items-center rounded-full transition',
                  current ? 'bg-accent text-accent-ink' : 'text-fg-muted',
                )}
              >
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className={current ? 'text-fg' : 'text-fg-muted'}>
                {label}
              </span>
            </>
          )
          return (
            <li key={id} className="flex min-w-0 flex-1">
              {to ? (
                <Link
                  to={to}
                  aria-current={current ? 'page' : undefined}
                  className={tabClass}
                >
                  {inner}
                </Link>
              ) : (
                <button type="button" onClick={onPress} className={tabClass}>
                  {inner}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
