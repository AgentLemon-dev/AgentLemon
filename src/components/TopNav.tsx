import { Link, useRoute } from '@/router/Router'
import { AccountMenu } from './auth/AccountMenu'
import { SettingsGear } from './nav/SettingsGear'
import { UpdatesBell } from './nav/UpdatesBell'
import { LemonMark } from './brand/LemonMark'
import { Wordmark } from './brand/Wordmark'
import { NavSearch } from './nav/NavSearch'
import { SITE_LINKS } from './nav/siteLinks'
import { cn } from './ui'

const navButton =
  'inline-flex h-10 items-center whitespace-nowrap rounded-full px-2.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg lg:px-3.5'

/**
 * The top bar. Left to right: the logo and the "AgentLemon" wordmark, the
 * site tabs, then (pushed to the right) the search field and account control.
 * The wordmark gives the tabs and search more room on tablets. The bar is 64px tall from md
 * up, with a hairline under it. Below md the tabs move into the sidebar (the
 * account control's menu opens it) and the search field collapses to an icon.
 */
export function TopNav() {
  const { route } = useRoute()

  return (
    // Relative to this header, the phone search covers the bar.
    <header
      data-site-header
      className="sticky top-0 z-30 border-b border-line bg-page"
    >
      <div className="mx-auto flex max-w-[1200px] items-center gap-3 px-4 py-2.5 max-md:flex-wrap sm:px-6 md:h-16 md:py-0 lg:gap-6 lg:px-10">
        <Link
          to="/"
          className="flex shrink-0 items-center gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
          aria-label="AgentLemon home"
        >
          <span className="grid size-9 place-items-center">
            <LemonMark className="size-6" />
          </span>
          <Wordmark className="hidden sm:block md:hidden lg:block" />
        </Link>

        <nav
          aria-label="Main"
          data-r="control"
          className="hidden shrink-0 items-center md:flex lg:gap-1"
        >
          {SITE_LINKS.map(({ to, label, labelPrefix, routes }) => {
            const current = routes.includes(route.name)
            return (
              <Link
                key={to}
                to={to}
                data-r="control"
                aria-current={current ? 'page' : undefined}
                aria-label={labelPrefix ? `${labelPrefix}${label}` : undefined}
                className={cn(
                  navButton,
                  current
                    ? 'bg-accent text-accent-ink'
                    : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                )}
              >
                {labelPrefix && (
                  <span aria-hidden="true" className="hidden xl:inline">
                    {labelPrefix}
                  </span>
                )}
                {label}
              </Link>
            )
          })}
        </nav>

        <NavSearch />

        {/* Never squeezed: the search narrows first. */}
        <div className="relative flex shrink-0 items-center max-md:ml-auto">
          <UpdatesBell />
          <SettingsGear />
          <AccountMenu />
        </div>
      </div>
    </header>
  )
}
