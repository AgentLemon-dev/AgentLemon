import { lazy, Suspense, useEffect, useLayoutEffect, type ComponentType } from 'react'
import { useAuth } from './auth/AuthProvider'
import { PageErrorBoundary } from './components/PageErrorBoundary'
import { PageHold } from './components/PageShell'
import { TopNav } from './components/TopNav'
import { OwnerPicturesProvider } from './components/profile/OwnerPictures'
import { BlocksSync } from './components/blocks/BlocksSync'
import { AnalyticsRunner } from './components/cookies/AnalyticsRunner'
import { CookieBar } from './components/cookies/CookieBar'
import { CookieChoicesLink } from './components/cookies/CookieChoicesLink'
import { BottomTabs } from './components/nav/BottomTabs'
import { FooterMenu } from './components/nav/FooterMenu'
import { FirstVisitPrompt } from './components/welcome/FirstVisitPrompt'
import { cn, GitHubIcon } from './components/ui'
import { BugReportFooterLink } from './components/bugReports/BugReportFooterLink'
import { useCompanyLimits } from './lib/companyLimits'
import { preloadablePage, whenIdle } from './lib/preloadPage'
import { HomePage } from './pages/HomePage'
import { Link, useRoute } from './router/Router'
import { legacyRedirect, type RouteName } from './router/routes'

const PracticePage =
  import.meta.env?.VITE_PRACTICE === '1' ? lazy(() => import('./practice/PracticePage')) : null
const PracticeBar =
  import.meta.env?.VITE_PRACTICE === '1' ? lazy(() => import('./practice/PracticeBar')) : null
const PracticeConnect = () => (
  <main className="mx-auto w-full max-w-3xl flex-1 p-6">
    <h1 className="text-2xl font-semibold">Connect AI apps</h1>
    <p className="mt-3">Not available on the practice site</p>
  </main>
)

// Every page but the home page is its own chunk. None of them, and nothing
// that reaches Firebase, is in the startup bundle (tests/auth-ui.test.ts).
const FrozenNotice = lazy(() => import('./components/nav/FrozenNotice'))
// Signed-in people only, so it is not in the startup bundle.
const TermsGate = lazy(() => import('./components/legal/TermsGate'))
const CompanyLimits = lazy(() => import('./components/company/CompanyLimits'))
const CompanyOffPage = lazy(() =>
  import('./components/company/CompanyOff').then((module) => ({
    default: module.CompanyOffPage,
  })),
)
const RequireAccount = lazy(() => import('./components/RequireAccount'))
// The main pages also download in the background, before anyone clicks them.
const AgentsPage = preloadablePage(() => import('./pages/AgentsPage'))
const CouncilsPage = preloadablePage(() => import('./pages/CouncilsPage'))
const RoomsPage = preloadablePage(() => import('./pages/RoomsPage'))
const StacksPage = preloadablePage(() => import('./pages/StacksPage'))
const SkillsPage = preloadablePage(() => import('./pages/SkillsPage'))
const PAGES: Record<Exclude<RouteName, 'home'>, ComponentType> = {
  agents: AgentsPage,
  search: lazy(() => import('./pages/SearchPage')),
  about: lazy(() => import('./pages/AboutPage')),
  me: lazy(() => import('./pages/MePage')),
  settings: lazy(() => import('./pages/SettingsPage')),
  connect:
    import.meta.env?.VITE_PRACTICE === '1' ? PracticeConnect : lazy(() => import('./pages/ConnectPage')),
  'find-people': lazy(() => import('./pages/FindPeoplePage')),
  connections: lazy(() => import('./pages/ConnectionsPage')),
  studio: lazy(() => import('./pages/StudioPage')),
  review: lazy(() => import('./pages/ReviewPage')),
  rooms: RoomsPage,
  room: RoomsPage,
  profile: lazy(() => import('./pages/ProfilePage')),
  councils: CouncilsPage,
  council: lazy(() => import('./pages/CouncilPage')),
  'council-member': lazy(() => import('./pages/CouncilMemberPage')),
  stacks: StacksPage,
  'stack-settings': lazy(() => import('./pages/StackSettingsPage')),
  skills: SkillsPage,
  'skill-upload': lazy(() => import('./pages/SkillUploadPage')),
  skill: lazy(() => import('./pages/SkillPage')),
  'demo-requests': lazy(() => import('./pages/DemoRequestsPage')),
  'bug-report': lazy(() => import('./pages/BugReportPage')),
  'bug-reports': lazy(() => import('./pages/BugReportsPage')),
  'content-report': lazy(() => import('./pages/ContentReportPage')),
  'content-reports': lazy(() => import('./pages/ContentReportsPage')),
  terms: lazy(() => import('./pages/TermsPage')),
  privacy: lazy(() => import('./pages/PrivacyPage')),
  enterprise: lazy(() => import('./pages/EnterprisePage')),
  suggestions: lazy(() => import('./pages/SuggestionsPage')),
  academy: lazy(() => import('./pages/AcademyPage')),
  'not-found': lazy(() => import('./pages/NotFoundPage')),
}

/** The pages a company's "Browse and download public items" switch covers. */
const BROWSE_PAGES: readonly RouteName[] = [
  'home',
  'agents',
  'search',
  'skills',
  'skill',
  'councils',
  'council',
  'council-member',
  'profile',
  'suggestions',
]
const STACK_PAGES: readonly RouteName[] = ['stacks', 'stack-settings']
const ROOM_PAGES: readonly RouteName[] = ['rooms', 'room']

export default function App() {
  return (
    <OwnerPicturesProvider>
      <RoutedApp />
    </OwnerPicturesProvider>
  )
}

/** The shell: nav, the routed page, the footer. */
function RoutedApp() {
  const { route, location, go } = useRoute()
  const { user } = useAuth()

  // The catalog moved to /agents, so an old /?agent=<id> link goes there.
  const redirect = legacyRedirect(
    location.pathname,
    location.search,
    window.location.hash,
  )
  useLayoutEffect(() => {
    if (redirect) go(redirect, { replace: true })
  }, [redirect, go])

  const { status } = useAuth()
  useEffect(() => {
    if (status === 'restoring') return
    return whenIdle(() => {
      void AgentsPage.preload()
      void SkillsPage.preload()
      void CouncilsPage.preload()
      // Rooms and Stacks bring the Firestore code, which a signed-out visitor
      // must not download (README 7.2).
      if (status === 'signed-in') {
        void RoomsPage.preload()
        void StacksPage.preload()
      }
    })
  }, [status])

  const limits = useCompanyLimits()
  const companyOff =
    (limits.includes('browse') && BROWSE_PAGES.includes(route.name)) ||
    (limits.includes('stacks') && STACK_PAGES.includes(route.name)) ||
    (limits.includes('rooms_open') && ROOM_PAGES.includes(route.name))
  const isRooms = ROOM_PAGES.includes(route.name)
  const loadingMessage = isRooms ? 'Loading rooms…' : undefined
  const Page =
    PracticePage && /^\/practice\/?$/.test(location.pathname)
      ? PracticePage
      : companyOff
        ? CompanyOffPage
        : route.name === 'home'
          ? null
          : PAGES[route.name]
  const pageKey = `${route.name}:${route.name === 'agents' ? '' : (route.params.handle ?? route.params.id ?? '')}:${route.params.kind ?? ''}:${route.params.version ?? ''}:${route.name === 'council' ? location.search : ''}:${route.name === 'connect' ? location.key : ''}`

  return (
    // A column so the footer sits at the bottom of short pages.
    <div className="flex min-h-dvh flex-col max-md:pb-[calc(4rem+env(safe-area-inset-bottom))]">
      {PracticeBar && (
        <Suspense fallback={null}>
          <PracticeBar />
        </Suspense>
      )}
      <TopNav />
      <AnalyticsRunner />
      <CookieBar />
      <FirstVisitPrompt />
      {user && (
        <Suspense fallback={null}>
          <TermsGate key={user.uid} uid={user.uid} />
        </Suspense>
      )}
      <BlocksSync />
      <Suspense fallback={null}>
        <FrozenNotice />
        <CompanyLimits />
      </Suspense>

      {redirect ? (
        <PageHold />
      ) : Page ? (
        // Keyed so each arrival mounts fresh, e.g. /u/a to /u/b, and so a
        // failed page does not stick to the next one.
        <PageErrorBoundary key={pageKey}>
          <Suspense fallback={<PageHold message={loadingMessage} />}>
            {isRooms && !companyOff ? (
              <RequireAccount
                title="Rooms"
                purpose="Join conversations and share AgentLemon agents, skills, and councils with other members."
                reason="Sign in to browse rooms."
                promptOnArrival={false}
                width="expanded"
                loadingMessage={loadingMessage}
              >
                <Page />
              </RequireAccount>
            ) : (
              <Page />
            )}
          </Suspense>
        </PageErrorBoundary>
      ) : (
        <HomePage />
      )}

      <footer className={cn('mx-auto mb-4 w-full max-w-7xl px-4 sm:px-6', route.name === 'enterprise' && 'pb-20')}>
        <div className={cn('flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 rounded-3xl bg-surface px-6 py-5 text-sm text-fg-muted sm:px-8 md:gap-y-3 md:py-6', route.name === 'enterprise' && 'pr-44 sm:pr-52')}>
          <Link to="/about" className="rounded-full hover:text-fg max-md:inline-flex max-md:min-h-11 max-md:items-center">
            About AgentLemon
          </Link>
          <FooterMenu label="Terms and privacy">
            {({ close, itemClass, tabIndex }) => (
              <>
                <Link
                  to="/terms"
                  role="menuitem"
                  tabIndex={tabIndex}
                  onClick={close}
                  className={itemClass}
                >
                  Terms
                </Link>
                <Link
                  to="/privacy"
                  role="menuitem"
                  tabIndex={tabIndex}
                  onClick={close}
                  className={itemClass}
                >
                  Privacy
                </Link>
              </>
            )}
          </FooterMenu>
          <CookieChoicesLink />
          <FooterMenu label="Report content or a bug">
            {({ close, itemClass, tabIndex, returnFocus }) => (
              <>
                <Link
                  to="/report-content"
                  role="menuitem"
                  tabIndex={tabIndex}
                  onClick={close}
                  className={itemClass}
                >
                  Report content
                </Link>
                <BugReportFooterLink
                  role="menuitem"
                  tabIndex={tabIndex}
                  className={itemClass}
                  onOpen={close}
                  returnFocus={returnFocus}
                />
              </>
            )}
          </FooterMenu>
          <a
            href="https://github.com/aarmenia10/AgentLemon"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full hover:text-fg max-md:min-h-11"
          >
            <GitHubIcon className="size-4" />
            Source on GitHub
          </a>
        </div>
        <p className="mt-4 text-center text-xs text-fg-muted">
          An Aidan Armenia and Thomas Certo Production.
        </p>
      </footer>
      <BottomTabs />
    </div>
  )
}
