import {
  ClipboardCheck,
  Flag,
  Bug,
  Settings,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import type { RouteName } from '@/router/routes'
import { SITE_LINKS, STACKS_LINK } from './siteLinks'

/**
 * One row in the sidebar. The sidebar renders a plain array of these, so a
 * later change (favorites, reordering) edits the array and not the markup.
 */
export interface SidebarItem {
  id: string
  to: string
  label: string
  icon: LucideIcon
  /** A count shown at the right, for example new demo requests. */
  badge?: number | null
  /** Routes that mark this row as the current page. Defaults to an exact path match. */
  routes?: readonly RouteName[]
}

/** Agents, Skills, Councils, Enterprise: the top bar's buttons, moved here on a phone. */
export function siteItems(): SidebarItem[] {
  return SITE_LINKS.map(({ to, label, icon, routes }) => ({
    id: to,
    to,
    label,
    icon,
    routes,
  }))
}

/** For a signed-out visitor on a phone: the themes live in Settings. */
export function visitorItems(): SidebarItem[] {
  return [
    ...siteItems(),
    { id: 'settings', to: '/settings', label: 'Settings', icon: Settings },
  ]
}

interface AdminItemOptions {
  isAdmin: boolean
  founder: boolean
  newDemoRequests: number | null
  newBugReports: number | null
  /** Open requests to look again at a removed item. Hidden when none. */
  reviewRequests?: number
}

/** Management links shared by the desktop Admin and phone More panels. */
export function adminItems(options: AdminItemOptions): SidebarItem[] {
  const items: SidebarItem[] = []
  if (options.founder)
    items.push({
      id: 'demo-requests',
      to: '/admin/demo-requests',
      label: 'Demo Requests',
      icon: ClipboardCheck,
      badge: options.newDemoRequests,
    })
  if (options.isAdmin)
    items.push({
      id: 'review',
      to: '/review',
      label: 'Review queue',
      icon: ClipboardCheck,
      badge: options.reviewRequests || null,
    })
  if (options.isAdmin)
    items.push({
      id: 'bug-reports',
      to: '/admin/bug-reports',
      label: 'Bug reports',
      icon: Bug,
      badge: options.newBugReports,
    })
  if (options.isAdmin)
    items.push({
      id: 'content-reports',
      to: '/admin/content-reports',
      label: 'Content reports',
      icon: Flag,
    })
  return items
}

export function accountItems(options: AdminItemOptions): SidebarItem[] {
  return [
    { id: 'me', to: '/me', label: 'Profile', icon: UserRound },
    { id: 'stacks', ...STACKS_LINK },
    ...adminItems(options),
  ]
}
