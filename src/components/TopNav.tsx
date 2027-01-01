import { Link, useRoute } from '@/router/Router'
import { useAuth } from '@/auth/AuthProvider'
import { AccountMenu } from './auth/AccountMenu'
import { SettingsGear } from './nav/SettingsGear'
import { UpdatesBell } from './nav/UpdatesBell'
import { LemonMark } from './brand/LemonMark'
import { Wordmark } from './brand/Wordmark'
import { useCompanyOff } from '@/lib/companyLimits'
import { NavSearch } from './nav/NavSearch'
import { SITE_LINKS, STACKS_LINK } from './nav/siteLinks'
import { cn } from './ui'

const navButton =
  'inline-flex h-10 items-center whitespace-nowrap rounded-full px-1 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg lg:px-2 lg:text-sm xl:px-2.5'

/**
 * The top bar. Left to right: the logo and the "AgentLemon" wordmark, the
 * site tabs, then (pushed to the right) the search field and account control.
 * The wordmark gives the tabs and search more room on tablets. The bar is 64px tall from md
 * up, with a hairline under it. Below md the bottom tabs and their More menu
 * take over from the top tabs.
 */
export function TopNav() {
  const browseOff = useCompanyOff('browse')
  const { status } = useAuth()
  const { route } = useRoute()
  const links = status === 'signed-in' ? [...SITE_LINKS, STACKS_LINK] : SITE_LINKS

  return (
    // Relative to this header, the phone search covers the bar.
    <header
      data-site-header
      className="sticky top-0 z-30 border-b border-line bg-page"
    >
      <div className="mx-auto flex max-w-[1200px] min-[1600px]:max-w-[75rem] items-center gap-3 px-4 py-2.5 sm:px-6 md:h-16 md:gap-1.5 md:px-2 md:py-0 lg:gap-2.5 lg:px-5 xl:gap-4 xl:px-8">
        <Link
          to="/"
          className="flex shrink-0 items-center gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
          aria-label="AgentLemon home"
        >
          <span className="grid size-9 place-items-center">
            <LemonMark className="size-6" />
          </span>
          <Wordmark className="hidden sm:max-md:block min-[68.75rem]:block" />
        </Link>

        <nav
          aria-label="Main"
          data-r="control"
          className="hidden shrink-0 items-center md:flex xl:gap-1"
        >
          {links.map(({ to, label, routes }) => {
            const current = routes.includes(route.name)
            return (
              <Link
                key={to}
                to={to}
                data-r="control"
                aria-current={current ? 'page' : undefined}
                className={cn(
                  navButton,
                  current
                    ? 'bg-accent text-accent-ink'
                    : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                )}
              >
                {label}
              </Link>
            )
          })}
        </nav>

        {browseOff ? <div className="flex-1" /> : <NavSearch />}

        {/* Never squeezed: the search narrows first. */}
        <div className="relative flex shrink-0 items-center">
          <UpdatesBell />
          <SettingsGear />
          <AccountMenu />
        </div>
      </div>
    </header>
  )
}
