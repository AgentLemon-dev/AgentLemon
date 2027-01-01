import { LogOut, ShieldCheck } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { describeAuthError } from '@/auth/authErrors'
import { useAskedTotal } from '@/lib/askedCounts'
import type { AuthUser } from '@/lib/auth'
import { isDemoFounder } from '@/lib/demoRequest'
import { isNewSignIn } from '@/lib/testAccounts'
import { Link, useRoute } from '@/router/Router'
import { OPEN_MENU_EVENT } from '../nav/BottomTabs'
import { Sidebar } from '../nav/Sidebar'
import { SidebarList } from '../nav/SidebarList'
import {
  accountItems,
  adminItems,
  siteItems,
  visitorItems,
} from '../nav/sidebarItems'
import { cn, primaryButtonClass } from '../ui'
import { EmailVerificationReminder } from './EmailVerificationReminder'
import { SignOutButton } from './SignOutButton'

const DESKTOP_MENU = '(min-width: 48rem)'

// The count costs reads, so opening the menu again soon after reuses it.
const ASKED_FRESH_MS = 5 * 60_000
let askedReadAt = 0

const resetByUser = new Map<string, Promise<void>>()
function testAccountReset(user: AuthUser): Promise<void> {
  const key = `${user.uid}@${user.signedInAt ?? ''}`
  let pending = resetByUser.get(key)
  if (!pending) {
    pending = isNewSignIn(user.uid, user.signedInAt)
      ? import('@/services/testAccounts')
          .then((module) => module.resetIfTestAccount(user))
          .then((wiped) => {
            if (!wiped) return
            // Start from a clean page so nothing from before the wipe lingers.
            // Never settles, so the welcome check waits for the new page.
            window.location.reload()
            return new Promise<void>(() => {})
          })
          .catch(() => {})
      : Promise.resolve()
    resetByUser.set(key, pending)
  }
  return pending
}

/** The desktop account controls and the sidebars opened by the phone's More tab. */
export function AccountMenu() {
  const { status, user } = useAuth()
  const signInButton = useRef<HTMLButtonElement>(null)
  const focusAfterSignOut = useRef(false)

  useEffect(() => {
    if (status === 'signed-out' && focusAfterSignOut.current) {
      focusAfterSignOut.current = false
      signInButton.current?.focus()
    }
  }, [status])

  if (status === 'restoring') {
    // Holds the slot while a returning session is confirmed, so the bar does not jump.
    return <span className="size-10" aria-hidden="true" />
  }

  if (status === 'signed-out' || !user)
    return <VisitorControl signInButton={signInButton} />

  return (
    <SignedInControl
      key={user.uid}
      user={user}
      focusAfterSignOut={focusAfterSignOut}
    />
  )
}

/** React to the same breakpoint that hides the bottom tabs. */
function usePhoneMenu(open: () => void, close: () => void) {
  const [desktop, setDesktop] = useState(false)
  useEffect(() => {
    const media = window.matchMedia(DESKTOP_MENU)
    const onModeChange = () => {
      setDesktop(media.matches)
      close()
    }
    const openOnPhone = () => {
      if (!media.matches) open()
    }
    setDesktop(media.matches)
    media.addEventListener('change', onModeChange)
    window.addEventListener(OPEN_MENU_EVENT, openOnPhone)
    return () => {
      media.removeEventListener('change', onModeChange)
      window.removeEventListener(OPEN_MENU_EVENT, openOnPhone)
    }
  }, [open, close])
  return desktop
}

/** Signed out. The desktop sign-in button and the phone More panel. */
function VisitorControl({
  signInButton,
}: {
  signInButton: RefObject<HTMLButtonElement | null>
}) {
  const { openSignIn } = useAuth()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const dismiss = useCallback(() => setOpen(false), [])
  const openMenu = useCallback(() => setOpen(true), [])
  usePhoneMenu(openMenu, dismiss)

  return (
    <>
      <button
        ref={signInButton}
        type="button"
        onClick={() => openSignIn()}
        data-r="control"
        className={cn(primaryButtonClass, 'max-md:hidden')}
      >
        Sign in
      </button>
      <Sidebar id={panelId} open={open} onDismiss={dismiss} title="Menu">
        <SidebarList
          label="Site"
          items={visitorItems()}
          onNavigate={() => setOpen(false)}
        />
        <button
          type="button"
          onClick={() => {
            setOpen(false)
            openSignIn()
          }}
          className={cn(primaryButtonClass, 'mt-5 w-full')}
        >
          Sign in
        </button>
      </Sidebar>
    </>
  )
}

function SignedInControl({
  user,
  focusAfterSignOut,
}: {
  user: AuthUser
  focusAfterSignOut: RefObject<boolean>
}) {
  const { needsEmailVerification, signOut } = useAuth()
  const { route } = useRoute()
  const [panel, setPanel] = useState<'account' | 'admin' | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const founder = isDemoFounder(user)
  const [newCount, setNewCount] = useState<number | null>(null)
  const [newBugCount, setNewBugCount] = useState<number | null>(null)
  useEffect(() => {
    if (!founder) return
    let active = true
    let stop: (() => void) | undefined
    void import('@/services/demoRequests')
      .then(({ watchDemoRequests }) => {
        if (!active) return
        stop = watchDemoRequests(
          (requests) => {
            if (active)
              setNewCount(requests.filter((r) => r.status === 'New').length)
          },
          () => {
            if (active) setNewCount(null)
          },
        )
      })
      .catch(() => {
        if (active) setNewCount(null)
      })
    return () => {
      active = false
      stop?.()
    }
  }, [founder])
  useEffect(() => {
    if (!isAdmin) return
    let active = true
    let stop: (() => void) | undefined
    void import('@/services/bugReports')
      .then(({ watchNewBugReportCount }) => {
        if (!active) return
        stop = watchNewBugReportCount(
          (count) => active && setNewBugCount(count),
          () => active && setNewBugCount(null),
        )
      })
      .catch(() => active && setNewBugCount(null))
    return () => {
      active = false
      stop?.()
    }
  }, [isAdmin])

  const [error, setError] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const adminButton = useRef<HTMLButtonElement>(null)
  const phoneOpener = useRef<HTMLElement | null>(null)
  const panelId = useId()

  const closePanel = useCallback(() => setPanel(null), [])
  const openPhoneMenu = useCallback(() => {
    phoneOpener.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    setPanel('account')
  }, [])
  const desktop = usePhoneMenu(openPhoneMenu, closePanel)

  const uid = user.uid
  const shouldCheckAdmin = desktop || panel === 'account'
  useEffect(() => {
    if (!shouldCheckAdmin) return
    let active = true
    const check = () => {
      void import('@/services/agents')
        .then(({ checkSessionAdmin }) => checkSessionAdmin(uid))
        .then((admin) => {
          if (active) setIsAdmin(admin)
        })
        .catch(() => {
          if (active) setIsAdmin(false)
        })
    }
    check()
    window.addEventListener('online', check)
    return () => {
      active = false
      window.removeEventListener('online', check)
    }
  }, [shouldCheckAdmin, uid])

  // Read only when an admin opens a menu that shows the number.
  const reviewRequests = useAskedTotal()
  useEffect(() => {
    if (!isAdmin || panel === null) return
    if (Date.now() - askedReadAt < ASKED_FRESH_MS) return
    askedReadAt = Date.now()
    // Without the number the link still works, so a failure is quiet.
    void import('@/services/removedItems')
      .then((s) => s.loadAsked())
      .catch(() => {
        askedReadAt = 0
      })
  }, [isAdmin, panel])

  // A listed test account wipes itself at sign-in, even with the sidebar closed.
  useEffect(() => {
    void testAccountReset(user)
  }, [user])

  const label = user.displayName || user.email
  const adminOptions = {
    isAdmin,
    founder,
    newDemoRequests: newCount,
    newBugReports: newBugCount,
    reviewRequests,
  }
  const management = adminItems(adminOptions)

  const dismiss = () => {
    closePanel()
    if (panel === 'admin') adminButton.current?.focus()
    else phoneOpener.current?.focus()
  }

  async function onPhoneSignOut() {
    if (signingOut) return
    setSigningOut(true)
    setError(null)
    try {
      await signOut()
      closePanel()
    } catch (err) {
      setError(describeAuthError(err, 'sign-out'))
    } finally {
      setSigningOut(false)
    }
  }

  async function onDesktopSignOut() {
    focusAfterSignOut.current = true
    try {
      await signOut()
    } catch (err) {
      focusAfterSignOut.current = false
      throw err
    }
  }

  return (
    <>
      {management.length > 0 && (
        <button
          ref={adminButton}
          type="button"
          aria-label="Admin"
          title="Admin"
          aria-haspopup="dialog"
          aria-expanded={panel === 'admin'}
          aria-controls={panel === 'admin' ? panelId : undefined}
          data-r="control"
          onClick={() => setPanel('admin')}
          className="hidden size-10 shrink-0 items-center justify-center rounded-full text-fg transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg md:inline-flex"
        >
          <ShieldCheck className="size-5" aria-hidden="true" />
        </button>
      )}
      {desktop && <SignOutButton signOut={onDesktopSignOut} />}
      <Link
        to="/me"
        aria-current={route.name === 'me' ? 'page' : undefined}
        aria-label={`Profile: ${label}${needsEmailVerification ? ', email not verified' : ''}`}
        data-r="control"
        className={cn(
          'group relative hidden size-10 shrink-0 items-center justify-center whitespace-nowrap rounded-full text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg md:inline-flex xl:w-auto xl:gap-2 xl:pl-0 xl:pr-3.5',
          route.name === 'me'
            ? 'bg-accent text-accent-ink'
            : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
        )}
      >
        <span data-avatar className="relative shrink-0">
          <Avatar name={label} url={user.avatarUrl} />
          {needsEmailVerification && (
            <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full bg-lemon ring-2 ring-page" />
          )}
        </span>
        <span className="hidden xl:inline">Profile</span>
        <span
          aria-hidden="true"
          className="invisible pointer-events-none absolute right-0 top-full z-10 mt-2 whitespace-nowrap rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-fg shadow-lift group-hover:visible group-focus-visible:visible xl:hidden"
        >
          Profile
        </span>
      </Link>

      <Sidebar
        id={panelId}
        open={panel !== null}
        onDismiss={dismiss}
        title={panel === 'admin' ? 'Admin' : 'Account'}
      >
        {panel === 'admin' ? (
          <SidebarList
            label="Admin pages"
            items={management}
            onNavigate={dismiss}
          />
        ) : (
          <>
            <div className="flex items-center gap-3 px-3.5 pb-3 pt-1">
              <span className="shrink-0">
                <Avatar name={label} url={user.avatarUrl} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
                  {user.displayName || 'Your account'}
                </p>
                <p className="truncate text-xs text-fg-muted">{user.email}</p>
              </div>
            </div>

            <EmailVerificationReminder className="mb-3" />

            {error && (
              <p role="alert" className="mx-3.5 mb-2 text-xs text-danger-text">
                {error}
              </p>
            )}

            <div className="mb-3 border-b border-line pb-3">
              <SidebarList
                label="Site"
                items={siteItems()}
                onNavigate={closePanel}
              />
            </div>

            <SidebarList
              label="Account"
              items={accountItems(adminOptions)}
              onNavigate={closePanel}
            />

            <div className="mt-3 border-t border-line pt-3">
              <button
                type="button"
                onClick={onPhoneSignOut}
                aria-disabled={signingOut || undefined}
                className="flex min-h-11 w-full items-center gap-3 rounded-2xl px-3.5 text-left text-sm font-medium text-fg transition hover:bg-surface-2 aria-disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
              >
                <LogOut className="size-4" aria-hidden="true" />
                {signingOut ? 'Signing out' : 'Sign out'}
              </button>
            </div>
          </>
        )}
      </Sidebar>
    </>
  )
}

/** The user's photo, or a circle with their first initial. */
function Avatar({ name, url }: { name: string; url: string | null }) {
  const [failed, setFailed] = useState(false)
  if (url && !failed) {
    return (
      <img
        src={url}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        data-avatar
        className="size-10 rounded-full object-cover"
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      data-avatar
      className="grid size-10 place-items-center rounded-full bg-accent text-base font-semibold uppercase text-accent-ink"
    >
      {name.trim().charAt(0) || '?'}
    </span>
  )
}
