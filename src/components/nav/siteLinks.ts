import {
  Building2,
  Bot,
  GraduationCap,
  Layers,
  MessagesSquare,
  Orbit,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import type { RouteName } from '@/router/routes'

export interface SiteLink {
  to: string
  label: string
  icon: LucideIcon
  /** Routes that count as "on this page" for the current-page highlight. */
  routes: readonly RouteName[]
}

/** Account navigation shared by the desktop bar and phone account menu. */
export const STACKS_LINK: SiteLink = {
  to: '/stacks',
  label: 'Stacks',
  icon: Orbit,
  routes: ['stacks', 'stack-settings'],
}

/**
 * The buttons in the top bar (md and up) and the first group in the sidebar
 * on a phone.
 */
export const SITE_LINKS: readonly SiteLink[] = [
  {
    to: '/academy',
    label: 'Academy',
    icon: GraduationCap,
    routes: ['academy'],
  },
  { to: '/agents', label: 'Agents', icon: Bot, routes: ['agents'] },
  { to: '/skills', label: 'Skills', icon: Layers, routes: ['skills', 'skill'] },
  {
    to: '/councils',
    label: 'Councils',
    icon: UsersRound,
    routes: ['councils', 'council', 'council-member'],
  },
  {
    to: '/rooms',
    label: 'Rooms',
    icon: MessagesSquare,
    routes: ['rooms', 'room'],
  },
  {
    to: '/enterprise',
    label: 'Enterprise Beta',
    icon: Building2,
    routes: ['enterprise'],
  },
]
