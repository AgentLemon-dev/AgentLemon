import { lazy, Suspense, useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { ThemePicker } from '@/components/appearance/ThemePicker'
import { REQUESTED_FLAG } from '@/lib/accountDeletion'
import { PageShell } from '@/components/PageShell'
import {
  SETTINGS_SECTIONS,
  sectionFromLocation,
  sectionPath,
  type SettingsSectionId,
} from '@/components/settings/sections'
import { SettingsSection as Section } from '@/components/settings/SettingsSection'
import { cn, primaryButtonClass } from '@/components/ui'
import { Link, useRoute } from '@/router/Router'

// Its own chunk: a visitor who is not signed in never downloads the profile,
// email, connector, and account code.
const PictureSwitch = lazy(() =>
  import('@/components/profile/PictureControls').then((m) => ({
    default: m.PictureSwitch,
  })),
)
const AccountSections = lazy(
  () => import('@/components/settings/AccountSections'),
)

/** Read when drawn, not when the page opened: the flag is set just before sign-out. */
function deletionRequested(): boolean {
  try {
    return sessionStorage.getItem(REQUESTED_FLAG) === '1'
  } catch {
    return false
  }
}

/**
 * A side list of sections beside one section at a time, full width. It opens
 * on General (`/settings`); the others are `?section=<id>`. Appearance is open
 * to everyone, signed in or not. The rest ask for sign-in. Unlike the signed-in
 * pages this page does not open the sign-in dialog on arrival, because a
 * visitor who only wants to change the look has no reason to sign in.
 */
export default function SettingsPage() {
  const { status, user, openSignIn } = useAuth()
  const { location } = useRoute()
  const signedIn = status === 'signed-in' && user !== null
  const section: SettingsSectionId = sectionFromLocation(
    location.search,
    window.location.hash,
  )
  // Section changes share one history entry so Close returns to the opener.
  // Signed out, only the sections that need no account are listed.
  const [isAdmin, setIsAdmin] = useState(false)
  const uid = user?.uid ?? null
  useEffect(() => {
    if (!uid) return
    let active = true
    import('@/services/agents')
      .then((m) => m.isCurrentUserAdmin())
      .then((admin) => active && setIsAdmin(admin))
      .catch(() => active && setIsAdmin(false))
    return () => {
      active = false
      setIsAdmin(false)
    }
  }, [uid])
  const listed = SETTINGS_SECTIONS.filter(
    (s) => (signedIn || !s.account) && (s.id !== 'testaccounts' || isAdmin),
  )

  return (
    <PageShell title="Settings" wide>
      <div className="mt-6 flex flex-col gap-6 text-sm md:flex-row md:gap-10">
        <nav aria-label="Settings sections" className="md:w-56 md:shrink-0">
          <ul className="flex flex-wrap gap-2 md:flex-col md:gap-1">
            {listed.map((item) => {
              const current = item.id === section
              return (
                <li key={item.id}>
                  <Link
                    to={sectionPath(item.id)}
                    replace
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 items-center rounded-lg px-3 font-medium md:w-full',
                      current
                        ? 'bg-surface-2 text-fg'
                        : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="min-w-0 flex-1 space-y-10">
          {section === 'appearance' ? (
            <Section id="settings-appearance" title="Appearance">
              <ThemePicker />
            </Section>
          ) : status === 'restoring' ? (
            <p aria-busy="true">Loading your account.</p>
          ) : signedIn ? (
            <Suspense fallback={<p aria-busy="true">Loading your settings.</p>}>
              {isAdmin && section === 'testaccounts' && <PictureSwitch />}
              <AccountSections section={section} />
            </Suspense>
          ) : (
            <Section id="settings-signin" title="Your account">
              {deletionRequested() && (
                <p
                  role="status"
                  className="mb-4 rounded-2xl bg-surface-2 p-4 text-fg"
                >
                  Your account is being deleted. It finishes within a day, and
                  you are signed out.
                </p>
              )}
              <p>
                Sign in to change your display name, username, and account
                details.
              </p>
              <button
                type="button"
                onClick={() =>
                  openSignIn({ reason: 'Sign in to open your settings.' })
                }
                className={`${primaryButtonClass} mt-4`}
              >
                Sign in
              </button>
            </Section>
          )}
        </div>
      </div>
    </PageShell>
  )
}
