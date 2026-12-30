import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  Bytes,
  deleteField,
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  startAfter,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  deleteDoc,
  disableNetwork,
  enableNetwork,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore'
import { useAuth } from '@/auth/AuthProvider'
import { Link, useRoute } from '@/router/Router'
import { PageShell } from '@/components/PageShell'
import { KindDots } from '@/components/home/HomeCard'
import { homeWrap } from '@/components/home/HomeSection'
import {
  ArrowIcon,
  cn,
  CopyButton,
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/ui'
import { EnterpriseBetaNotice } from '@/components/enterprise/EnterpriseBetaNotice'
import {
  EnterpriseTour,
  tourStep,
} from '@/components/enterprise/EnterpriseTour'
import {
  count,
  Door,
  groupByTeam,
  input,
  panel,
  Person,
  row,
  rows,
  TeamButtons,
  TeamCards,
  textAction,
} from '@/components/enterprise/workspaceParts'
import { BookOpen, SlidersHorizontal, Users } from 'lucide-react'
import RequestDemo from '@/components/RequestDemo'
import {
  DNS_LABEL,
  dnsHost,
  dnsValue,
  isPersonalEmailDomain,
} from '@/lib/enterpriseVerification'
import { getFirebaseServices } from '@/lib/firebase'
import { useCompanyOff } from '@/lib/companyLimits'
import { CompanyOffNote } from '@/components/company/CompanyOff'

// Only administrators ever load it.
const MemberRules = lazy(() => import('@/components/enterprise/MemberRules'))

const sampleLibrary = [
  { name: 'Board Memo Editor', kind: 'skill', label: 'Skill' },
  { name: 'Financial Model Reviewer', kind: 'agent', label: 'Agent' },
  { name: 'New Hire Briefing', kind: 'skill', label: 'Skill' },
] as const

const hasPersonalEmail = (user: { email: string } | null) =>
  isPersonalEmailDomain(user?.email.split('@')[1] ?? '')

function EnterpriseLanding({ children }: { children?: ReactNode }) {
  const auth = useAuth()
  const signedOut = auth.status === 'signed-out'
  const personal = hasPersonalEmail(auth.user)
  const walkthrough = useRef<HTMLButtonElement>(null)
  const [walkthroughOpen, setWalkthroughOpen] = useState(false)

  return (
    <main className="flex-1">
      <div className={cn(homeWrap, 'pt-6 pb-14 md:pt-10 md:pb-24')}>
        {auth.status === 'signed-in' && (
          <div className="mb-8 flex min-h-14 justify-end border-b border-line/55 pb-3 md:mb-14">
            <span className="self-center break-all text-sm text-fg-muted">
              {auth.user?.email}
            </span>
          </div>
        )}

        <div className="grid items-center gap-10 md:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16">
          <div className="relative flex min-w-0 flex-col items-start gap-5">
            <p className="eyebrow text-accent-fg">Enterprise Beta</p>
            <EnterpriseBetaNotice />
            <h1
              tabIndex={-1}
              className="text-[clamp(2.25rem,5vw,4rem)] leading-[1.06] font-semibold tracking-[-0.03em] text-balance outline-none"
            >
              A private secure library for your team’s AI agents and skills
            </h1>
            <p className="max-w-[30em] text-lg leading-relaxed text-pretty text-fg-muted">
              Give colleagues one place to find, download, and reuse the tools
              your team builds.
            </p>

            {signedOut ? <StartActions /> : children}

            <div
              className={cn(
                'flex flex-wrap gap-x-6',
                (signedOut || personal) && '-mt-5',
              )}
            >
              {auth.user && !personal && (
                <Link className={textAction} to="/enterprise?tour">
                  Take a quick tour
                </Link>
              )}
              <button
                ref={walkthrough}
                type="button"
                className={textAction}
                aria-haspopup="dialog"
                onClick={() => setWalkthroughOpen(true)}
              >
                Book a walkthrough
              </button>
            </div>
          </div>

          <section
            aria-labelledby="sample-company-library"
            className="rounded-3xl border border-line/55 bg-surface p-5 sm:p-8"
          >
            <h2
              id="sample-company-library"
              className="text-lg font-semibold tracking-normal"
            >
              Sample company library
            </h2>
            <ul className="mt-4 divide-y divide-line/55 border-t border-line/55">
              {sampleLibrary.map(({ name, kind, label }) => (
                <li
                  key={name}
                  className="flex items-center justify-between gap-3 py-4"
                >
                  <span className="text-sm font-semibold sm:text-base">
                    {name}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-2 text-sm text-fg-muted">
                    <KindDots kind={kind} />
                    {label}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
      <RequestDemo
        open={walkthroughOpen}
        onClosed={() => {
          setWalkthroughOpen(false)
          walkthrough.current?.focus()
        }}
      />
    </main>
  )
}

const workspacePath = '/enterprise?workspace'

/** The ways to start, for anyone not yet signed in with a work email. */
function StartActions() {
  const auth = useAuth()
  const { go } = useRoute()
  return (
    <div className="mt-1">
      <div className="flex flex-wrap gap-3">
        <Link to="/enterprise?tour" className={primaryButtonClass}>
          Take a quick tour
          <ArrowIcon />
        </Link>
        <Link
          to="/enterprise?setup"
          className={cn(secondaryButtonClass, 'border border-line')}
        >
          Register your company
        </Link>
      </div>
      <button
        type="button"
        className="group mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm text-fg-muted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-fg"
        onClick={() => {
          // The sign-in window opens over the workspace page, so signing in
          // leads straight there.
          go(workspacePath)
          if (!auth.user)
            auth.openSignIn({ reason: 'Sign in using your company email.' })
        }}
      >
        Already registered?{' '}
        <span className="font-semibold text-fg underline underline-offset-4 group-hover:text-accent-fg">
          Sign in
        </span>
      </button>
    </div>
  )
}

/** The workspace address for a visitor with no account open. */
function WorkspaceSignIn() {
  const auth = useAuth()
  return (
    <section className={panel}>
      <p className="text-base">
        Sign in with your work email to open your company’s workspace. New here?
        Create an account with your work email, then ask to join.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={primaryButtonClass}
          onClick={() =>
            auth.openSignIn({ reason: 'Sign in using your company email.' })
          }
        >
          Sign in
        </button>
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() =>
            auth.openSignIn({
              mode: 'sign-up',
              reason: 'Create an account using your company email.',
            })
          }
        >
          Create an account
        </button>
      </div>
      <p className="text-base">
        Is your company new to AgentLemon?{' '}
        <Link to="/enterprise?setup" className="underline">
          Register your company
        </Link>
      </p>
    </section>
  )
}

/** Company setup for a visitor with no account open: the steps, then a way in. */
function SetupSignIn() {
  const auth = useAuth()
  return (
    <section className={panel}>
      <h2 className="text-2xl font-semibold">How it works</h2>
      <ol className="list-decimal space-y-2 pl-5 text-base">
        <li>Create an account with your work email, or sign in.</li>
        <li>Confirm your email and enter your company’s name.</li>
        <li>
          Get your code and add it to your web address settings. We open your
          workspace when we find it.
        </li>
      </ol>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={primaryButtonClass}
          onClick={() =>
            auth.openSignIn({
              mode: 'sign-up',
              reason: 'Register using your company email.',
            })
          }
        >
          Create an account
        </button>
        <button
          type="button"
          className={secondaryButtonClass}
          onClick={() =>
            auth.openSignIn({ reason: 'Sign in using your company email.' })
          }
        >
          I already have an account
        </button>
      </div>
    </section>
  )
}

/** For someone signed in with Gmail or another personal email. */
function PersonalEmail({ email, setup }: { email: string; setup: boolean }) {
  const auth = useAuth()
  const [failed, setFailed] = useState(false)
  return (
    <section className={panel}>
      <h2 className="text-2xl font-semibold">Use your work email</h2>
      <p className="text-base break-words">
        You’re signed in as {email}, which is a personal email. To{' '}
        {setup ? 'register a company' : 'open your company’s workspace'}, sign
        out, then use an email at your company’s own web address.
      </p>
      <button
        type="button"
        className={primaryButtonClass}
        onClick={() => {
          setFailed(false)
          void auth.signOut().catch(() => setFailed(true))
        }}
      >
        Sign out and continue
      </button>
      {failed && <p role="alert">Could not sign you out. Try again.</p>}
    </section>
  )
}

function VerifyEmail() {
  const auth = useAuth()
  return (
    <div className="space-y-3">
      <p>Verify your company email before continuing.</p>
      <div className="flex flex-wrap gap-3">
        <button
          className={primaryButtonClass}
          onClick={() =>
            void auth
              .sendVerificationEmail()
              .catch(() =>
                alert('Could not send verification email. Try again.'),
              )
          }
        >
          Send verification email
        </button>
        <button
          className={secondaryButtonClass}
          onClick={() =>
            void auth
              .refreshUser()
              .catch(() => alert('Could not refresh your account. Try again.'))
          }
        >
          I have verified my email
        </button>
      </div>
    </div>
  )
}

/**
 * Waits until the database will see the email as verified. Right after someone
 * confirms their email the page knows, but the sign-in token the rules read
 * can still say "unverified", and every company request would be refused.
 */
function VerifiedSession({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'checking' | 'ready' | 'failed'>(
    'checking',
  )
  useEffect(() => {
    let live = true
    async function check() {
      const { auth, db } = getFirebaseServices()
      const token = await auth.currentUser?.getIdTokenResult()
      if (token?.claims.email_verified !== true) {
        await auth.currentUser?.getIdToken(true)
        // The open connection still carries the old token, so reconnect.
        await disableNetwork(db)
        await enableNetwork(db)
      }
      if (live) setState('ready')
    }
    void check().catch(() => {
      if (live) setState('failed')
    })
    return () => {
      live = false
    }
  }, [])
  if (state === 'failed')
    return (
      <p role="status">Could not check your account. Reload to try again.</p>
    )
  if (state === 'checking') return <p role="status">Checking your account…</p>
  return children
}

/** The screens of a company workspace: `/enterprise?workspace=<view>`. */
type WorkspaceView = 'home' | 'library' | 'access' | 'rules'
type WorkspaceInfo = { uid: string; name: string; admin: boolean }

const libraryPath = '/enterprise?workspace=library'
const accessPath = '/enterprise?workspace=access'
const rulesPath = '/enterprise?workspace=rules'

export default function EnterprisePage() {
  const auth = useAuth()
  const { location } = useRoute()
  const params = new URLSearchParams(location.search)
  const user = auth.user
  const [loadedInfo, setInfo] = useState<WorkspaceInfo>()
  const info = loadedInfo?.uid === user?.uid ? loadedInfo : undefined
  const asked = params.get('workspace')
  const view: WorkspaceView =
    asked === 'library' || asked === 'access' || asked === 'rules'
      ? asked
      : 'home'

  // The router treats a new query string as the same page, so moving between
  // the workspace screens has to announce the new heading here.
  const tour = params.has('tour') ? tourStep(params.get('tour')) : undefined
  const setup = params.has('setup')
  const screen = tour ? `tour ${tour}` : setup ? 'setup' : view
  const lastScreen = useRef(screen)
  useEffect(() => {
    if (lastScreen.current === screen) return
    lastScreen.current = screen
    window.scrollTo(0, 0)
    document
      .querySelector<HTMLElement>('main h1')
      ?.focus({ preventScroll: true })
  }, [screen])

  const restoring = <p role="status">Restoring session…</p>

  if (tour) return <EnterpriseTour step={tour} />

  if (params.has('demo')) {
    return (
      <PageShell title="Enterprise Demo">
        <RequestDemo />
        <Link className={textAction} to="/enterprise">
          Back to Enterprise Beta
        </Link>
        <p className="my-4">
          Try a private demo workspace with a verified company email. No DNS
          verification is required. Demo access does not verify company
          ownership.
        </p>
        {auth.status === 'restoring' ? (
          restoring
        ) : !user ? (
          <div className="flex flex-wrap gap-3">
            <button
              className={secondaryButtonClass}
              onClick={() =>
                auth.openSignIn({
                  mode: 'sign-up',
                  reason: 'Register using your company email.',
                })
              }
            >
              Create an account
            </button>
            <button
              className={secondaryButtonClass}
              onClick={() =>
                auth.openSignIn({ reason: 'Sign in using your company email.' })
              }
            >
              Employee sign in
            </button>
          </div>
        ) : !user.emailVerified ? (
          <VerifyEmail />
        ) : (
          <VerifiedSession key={user.uid + ':' + user.email}>
            <DemoWorkspace
              key={params.get('demo')}
              uid={user.uid}
              email={user.email}
            />
          </VerifiedSession>
        )}
      </PageShell>
    )
  }

  const workspace = params.has('workspace')
  let actions: ReactNode
  if (auth.status === 'restoring') actions = restoring
  else if (!user)
    actions = setup ? <SetupSignIn /> : workspace && <WorkspaceSignIn />
  else if (hasPersonalEmail(user))
    actions =
      setup || workspace ? (
        <PersonalEmail email={user.email} setup={setup} />
      ) : (
        <StartActions />
      )
  else if (!user.emailVerified) actions = <VerifyEmail />
  else
    actions = (
      <VerifiedSession key={user.uid + ':' + user.email}>
        <Workspace
          uid={user.uid}
          email={user.email}
          view={workspace ? view : undefined}
          setup={setup}
          onInfo={setInfo}
        />
      </VerifiedSession>
    )
  if (setup || workspace) {
    const title = !workspace
      ? 'Company setup'
      : auth.status === 'signed-out'
        ? 'Sign in to your workspace'
        : view === 'library'
          ? 'Company library'
          : view === 'access'
            ? 'Employee access'
            : view === 'rules'
              ? 'Member rules'
              : info
                ? `${info.name} workspace`
                : 'Your workspace'
    const inside = workspace && view !== 'home' && info?.admin
    return (
      <PageShell
        title={title}
        wide={workspace && (view === 'home' || view === 'library')}
      >
        <Link
          className={textAction}
          to={inside ? '/enterprise?workspace' : '/enterprise'}
        >
          {inside ? 'Back to workspace home' : 'Back to Enterprise Beta'}
        </Link>
        {actions}
      </PageShell>
    )
  }
  return <EnterpriseLanding>{actions}</EnterpriseLanding>
}

function DemoWorkspace({ uid, email }: { uid: string; email: string }) {
  const [workspace, setWorkspace] = useState(() => {
    const code = new URLSearchParams(window.location.search).get('demo')
    return code && /^[a-zA-Z0-9_-]+$/.test(code) ? code : uid
  })
  const own = workspace === uid
  const [code, setCode] = useState(own ? '' : workspace)
  // Counts button presses, so each one checks access again and shows the result.
  const [opened, setOpened] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (opened === 0) return
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView()
  }, [opened])

  function openWorkspace(id: string) {
    setWorkspace(id)
    setCode(id === uid ? '' : id)
    setOpened((count) => count + 1)
  }

  // The rules refuse every demo to these addresses, so offer no buttons.
  if (isPersonalEmailDomain(email.split('@')[1] ?? ''))
    return (
      <div className="space-y-4">
        <p>Signed in as {email}</p>
        <p role="status">
          Demo workspaces need a work email, and you’re signed in with a
          personal one. Sign out, then sign in with your work email to try the
          demo.
        </p>
      </div>
    )

  return (
    <div className="space-y-4">
      <p>Signed in as {email}</p>
      <form
        className={panel}
        onSubmit={(event) => {
          event.preventDefault()
          openWorkspace(code)
        }}
      >
        <label className="block">
          Invited to a coworker’s workspace? Enter its invitation code.
          <input
            className={input}
            value={code}
            onChange={(e) => setCode(e.target.value.trim())}
            required
            // Browsers ignore the whole pattern unless the hyphen is escaped.
            pattern="[a-zA-Z0-9_\-]+"
            title="Use only the code, not a link. Codes have letters, numbers, hyphens and underscores."
          />
        </label>
        <button className={primaryButtonClass}>Open workspace</button>
        {!own && (
          <button
            type="button"
            className="ml-3 underline"
            onClick={() => openWorkspace(uid)}
          >
            Back to my demo
          </button>
        )}
      </form>
      <h2
        ref={heading}
        tabIndex={-1}
        className="scroll-mt-24 text-2xl font-semibold outline-none"
      >
        {own ? 'Your demo workspace' : 'Your coworker’s workspace'}
      </h2>
      <DemoAccess
        key={workspace + ':' + opened}
        workspace={workspace}
        uid={uid}
        email={email}
      />
    </div>
  )
}

function DemoAccess({
  workspace,
  uid,
  email,
}: {
  workspace: string
  uid: string
  email: string
}) {
  const { db } = getFirebaseServices()
  const domain = email.split('@')[1]?.toLowerCase() ?? ''
  const [role, setRole] = useState<string | null>(null)
  const [message, setMessage] = useState('Checking demo access…')

  useEffect(() => {
    let live = true
    const org = doc(db, 'enterprise_demos', workspace)
    if (workspace === uid) {
      async function connect() {
        const current = await getDocFromServer(org)
        if (!current.exists())
          await setDoc(org, { owner: uid, email, domain, name: domain })
        if (live) setRole('admin')
      }
      void connect().catch(() => {
        if (live) setMessage('Demo unavailable. Use a verified company email.')
      })
      return () => {
        live = false
      }
    }
    const stop = onSnapshot(
      doc(org, 'members', uid),
      { includeMetadataChanges: true },
      (snap) => {
        setRole(
          !snap.metadata.fromCache &&
            snap.data()?.active &&
            snap.data()?.email === email
            ? 'member'
            : null,
        )
        setMessage('Request access using your invitation.')
      },
      () => {
        setRole(null)
        setMessage('Demo unavailable. Check your invitation.')
      },
    )
    return stop
  }, [db, workspace, uid, email, domain])

  if (role)
    return (
      <Repository
        key={workspace + ':' + role}
        domain={workspace}
        uid={uid}
        email={email}
        admin={role === 'admin'}
        demo
      />
    )
  return (
    <>
      <p role="status">{message}</p>
      {workspace !== uid && (
        <button
          className={primaryButtonClass}
          onClick={() => {
            void setDoc(
              doc(db, 'enterprise_demos', workspace, 'requests', uid),
              { email },
            )
              .then(() =>
                setMessage(
                  'Request sent. Your administrator must approve access.',
                ),
              )
              .catch(() =>
                setMessage(
                  'Access request not accepted. Check your invitation.',
                ),
              )
          }}
        >
          Request demo access
        </button>
      )}
    </>
  )
}

type CompanyAccount = { uid: string; email: string }

function Workspace({
  uid,
  email,
  view,
  setup,
  onInfo,
}: CompanyAccount & {
  /** Undefined on the landing page, which only offers the way in. */
  view?: WorkspaceView
  setup: boolean
  onInfo: (info: WorkspaceInfo) => void
}) {
  const { go } = useRoute()
  const domain = email.split('@')[1]?.toLowerCase() ?? ''
  const { db } = getFirebaseServices()
  const [membership, setMembership] = useState<DocumentData | null>()
  const [failed, setFailed] = useState(false)
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'enterprise_orgs', domain, 'members', uid),
        { includeMetadataChanges: true },
        (snap) =>
          setMembership(
            snap.metadata.fromCache ? undefined : (snap.data() ?? null),
          ),
        () => setFailed(true),
      ),
    [db, domain, uid],
  )

  // Members can only use the library, so they skip the home screen.
  const membersOnly =
    membership?.active && membership.role !== 'admin' && view !== undefined
  useEffect(() => {
    if (membersOnly && view !== 'library') go(libraryPath, { replace: true })
  }, [membersOnly, view, go])

  if (failed)
    return (
      <p role="status">Could not check company access. Reload to try again.</p>
    )
  if (membership === undefined)
    return <p role="status">Checking company access…</p>
  if (!membership)
    return (
      <CompanySetup
        uid={uid}
        email={email}
        domain={domain}
        open={setup}
        joining={view !== undefined}
      />
    )
  if (!membership.active)
    return (
      <p role="status">
        Company access is disabled. Contact your company administrator.
      </p>
    )
  if (!view)
    return (
      <Link to="/enterprise?workspace" className={primaryButtonClass}>
        Open your workspace <ArrowIcon />
      </Link>
    )
  return (
    <Repository
      key={membership.role}
      domain={domain}
      uid={uid}
      email={email}
      admin={membership.role === 'admin'}
      view={membersOnly ? 'library' : view}
      onInfo={onInfo}
    />
  )
}

function CompanySetup({
  uid,
  email,
  domain,
  open,
  joining,
}: CompanyAccount & {
  domain: string
  open: boolean
  /** They came to open a workspace, so asking to join comes first. */
  joining: boolean
}) {
  const { db } = getFirebaseServices()
  const [pending, setPending] = useState<boolean>()
  const [challenge, setChallenge] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const options = { includeMetadataChanges: true }
    const onError = () => setFailed(true)
    const stopRequest = onSnapshot(
      doc(db, 'enterprise_orgs', domain, 'requests', uid),
      options,
      (snap) => {
        setPending(
          snap.metadata.fromCache || snap.metadata.hasPendingWrites
            ? undefined
            : snap.exists(),
        )
      },
      onError,
    )
    const stopRegistration = onSnapshot(
      doc(db, 'enterprise_registrations', uid),
      options,
      (snap) => {
        const data = snap.data()
        setChallenge(
          snap.metadata.fromCache || snap.metadata.hasPendingWrites
            ? undefined
            : data?.domain === domain
              ? (data.challenge ?? '')
              : '',
        )
      },
      onError,
    )
    return () => {
      stopRequest()
      stopRegistration()
    }
  }, [db, domain, uid])

  const requestAccess = () =>
    setDoc(doc(db, 'enterprise_orgs', domain, 'requests', uid), { email })

  async function act(work: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try {
      await work()
    } catch {
      setMessage('Something went wrong. Reload the page and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function join() {
    try {
      await requestAccess()
    } catch (error) {
      // The rules refuse a request when the company has no workspace.
      if (!isDenied(error)) throw error
      setMessage(
        `We couldn’t find a workspace for ${domain}. If your company is new here, choose “Register your company”.`,
      )
    }
  }

  async function register() {
    // If a colleague already set the company up, ask to join it instead.
    try {
      await requestAccess()
      return
    } catch (error) {
      if (!isDenied(error)) throw error
    }
    await setDoc(doc(db, 'enterprise_registrations', uid), {
      domain,
      name: name.trim(),
      challenge: crypto.randomUUID(),
    })
  }

  if (failed)
    return (
      <p role="status">Could not check company setup. Reload to try again.</p>
    )
  if (pending === undefined || challenge === undefined)
    return <p role="status">Checking company setup…</p>
  if (pending)
    return (
      <p role="status">
        Access requested. Waiting for your company administrator’s approval.
      </p>
    )
  if (!open && joining && !challenge)
    return (
      <section className={panel}>
        <h2 className="text-2xl font-semibold">Ask to join your company</h2>
        <p className="text-base break-words">
          You’re signed in as {email}, but you’re not in a company workspace
          yet. If your company already has one, ask to join and its
          administrator will approve you. If it doesn’t, register it first.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            className={primaryButtonClass}
            disabled={busy}
            onClick={() => void act(join)}
          >
            Request workspace access
          </button>
          <Link to="/enterprise?setup" className={secondaryButtonClass}>
            Register your company
          </Link>
        </div>
        {message && <p role="status">{message}</p>}
      </section>
    )
  if (!open)
    return (
      <>
        <Link to="/enterprise?setup" className={primaryButtonClass}>
          {challenge ? 'Continue company setup' : 'Register your company'}
        </Link>
        <button
          type="button"
          className={textAction}
          disabled={busy}
          onClick={() => void act(join)}
        >
          Request workspace access
        </button>
        {message && <p role="status">{message}</p>}
      </>
    )
  return (
    <>
      <p className="my-3">Signed in as {email}</p>
      {challenge ? (
        <DnsSteps domain={domain} challenge={challenge} />
      ) : (
        <form
          className={panel}
          onSubmit={(event) => {
            event.preventDefault()
            void act(register)
          }}
        >
          <h2 className="text-2xl font-semibold">Register a company</h2>
          <p>
            Next, you’ll get a code to add to the settings for {domain}. It
            proves that your company controls that web address.
          </p>
          <label className="block">
            Company name
            <input
              className={input}
              required
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <button className={primaryButtonClass} disabled={busy}>
            Get your code
          </button>
        </form>
      )}
      <p role="status">{message}</p>
    </>
  )
}

const isDenied = (error: unknown) =>
  (error as { code?: string }).code === 'permission-denied'

function DnsSteps({
  domain,
  challenge,
}: {
  domain: string
  challenge: string
}) {
  const value = dnsValue(challenge)
  return (
    <section className={panel}>
      <h2 className="text-2xl font-semibold">Add your code</h2>
      <p>
        Sign in where your company manages {domain} (for example GoDaddy,
        Namecheap or Cloudflare), open the DNS settings and add this record. If
        someone else looks after your website, send them these details.
      </p>
      <dl className="space-y-3">
        <DnsField label="Type" value="TXT" />
        <DnsField label="Name or host" value={DNS_LABEL} copy />
        <DnsField label="Value" value={value} copy />
      </dl>
      <p className="text-sm break-words text-fg-muted">
        The full name is {dnsHost(domain)}. Most providers add your web address
        for you. If yours doesn’t, enter the full name.
      </p>
      <p>
        We look for the code about every 30 minutes and open your workspace when
        we find it. New DNS records can take up to 48 hours to appear. You can
        close this page and come back later.
      </p>
    </section>
  )
}

function DnsField({
  label,
  value,
  copy = false,
}: {
  label: string
  value: string
  copy?: boolean
}) {
  return (
    <div>
      <dt className="text-sm text-fg-muted">{label}</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 break-all">{value}</code>
        {copy && (
          <CopyButton text={value} label={`Copy ${label.toLowerCase()}`} />
        )}
      </dd>
    </div>
  )
}

function Repository({
  domain,
  uid,
  email,
  admin,
  demo = false,
  view,
  onInfo,
}: {
  domain: string
  uid: string
  email: string
  admin: boolean
  demo?: boolean
  /** One workspace screen. A demo has none and shows everything on one page. */
  view?: WorkspaceView
  onInfo?: (info: WorkspaceInfo) => void
}) {
  const { db } = getFirebaseServices()
  const org = doc(db, demo ? 'enterprise_demos' : 'enterprise_orgs', domain)
  const [items, setItems] = useState<Array<DocumentData & { id: string }>>([])
  const [requests, setRequests] = useState<
    Array<DocumentData & { id: string }>
  >([])
  const [members, setMembers] = useState<Array<DocumentData & { id: string }>>(
    [],
  )
  const addOff = useCompanyOff('library_add')
  const downloadOff = useCompanyOff('library_download') && !demo
  const [company, setCompany] = useState(domain)
  const [inviteEmail, setInviteEmail] = useState('')
  const [search, setSearch] = useState('')
  const [team, setTeam] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('')
  const [kind, setKind] = useState('agent')
  const [file, setFile] = useState<File | null>(null)
  const [adding, setAdding] = useState(false)
  const [load, setLoad] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    const org = doc(db, demo ? 'enterprise_demos' : 'enterprise_orgs', domain)
    const read = async (sub: string) => {
      const result: Array<DocumentData & { id: string }> = []
      let cursor: QueryDocumentSnapshot | undefined
      do {
        const page = await getDocsFromServer(
          query(
            collection(org, sub),
            limit(50),
            ...(cursor ? [startAfter(cursor)] : []),
          ),
        )
        result.push(
          ...page.docs.map((snap) => ({ ...snap.data(), id: snap.id })),
        )
        cursor = page.docs.length === 50 ? page.docs.at(-1) : undefined
      } while (cursor)
      return result
    }
    const name = (await getDocFromServer(org)).data()?.name ?? domain
    setCompany(name)
    onInfo?.({ uid, name, admin })
    setItems(await read('items'))
    if (admin) {
      setRequests(await read('requests'))
      setMembers(await read('members'))
    }
    setLoad('ready')
  }, [db, domain, admin, demo, uid, onInfo])
  useEffect(() => {
    void refresh().catch(() => setLoad('failed'))
  }, [refresh])
  async function act(work: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try {
      await work()
      await refresh()
    } catch {
      setMessage(
        'Action could not be completed. Please check access and try again.',
      )
    } finally {
      setBusy(false)
    }
  }
  function reset() {
    setAdding(false)
    setEditing(null)
    setName('')
    setDescription('')
    setCategory('')
    setKind('agent')
    setFile(null)
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void act(async () => {
      if (
        (!editing && !file) ||
        (file && (file.size === 0 || file.size > 262144))
      )
        throw new Error('Invalid file size')
      const fields = { name: name.trim(), description, category, kind }
      const contents = file && {
        file: Bytes.fromUint8Array(new Uint8Array(await file.arrayBuffer())),
      }
      const item = editing
        ? doc(org, 'items', editing)
        : doc(collection(org, 'items'))
      const batch = writeBatch(db)
      // A demo keeps the file in the item. A workspace keeps it beside it, so
      // the download switch can cover it (docs/ENTERPRISE.md).
      const attachment = file &&
        contents && {
          filename: file.name,
          ...(demo ? contents : editing ? { file: deleteField() } : {}),
        }
      if (editing) batch.update(item, { ...fields, ...attachment })
      else
        batch.set(item, {
          ...fields,
          ...attachment,
          owner: uid,
          creator: email,
          createdAt: serverTimestamp(),
        })
      if (contents && !demo) batch.set(doc(org, 'files', item.id), contents)
      await batch.commit()
      reset()
    })
  }
  if (load === 'failed')
    return (
      <p role="status">
        Could not load your workspace. Reload the page to try again.
      </p>
    )
  if (load === 'loading') return <p role="status">Loading your workspace…</p>

  if (view === 'home')
    return (
      <>
        <p className="mb-6 text-base text-fg-muted">What do you want to do?</p>
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <Door
            to={libraryPath}
            title="Company library"
            icon={
              <BookOpen
                className="size-12 md:size-16"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            }
            className="bg-accent text-accent-ink"
          >
            {items.length === 0
              ? 'Add the first agent or skill for your team.'
              : `${count(items.length, 'agent or skill', 'agents and skills')} your team shares.`}
          </Door>
          <Door
            to={accessPath}
            title="Employee access"
            icon={
              <Users
                className="size-12 md:size-16"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            }
            className="bg-surface text-fg"
            badge={requests.length > 0 && `${requests.length} waiting`}
          >
            {count(
              members.filter((member) => member.active).length,
              'person',
              'people',
            )}
            {requests.length > 0
              ? `, plus ${count(requests.length, 'request', 'requests')} to join.`
              : ' can use this workspace.'}
          </Door>
          <Door
            to={rulesPath}
            title="Member rules"
            icon={
              <SlidersHorizontal
                className="size-12 md:size-16"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            }
            className="bg-surface text-fg"
          >
            Choose what members can and can’t do.
          </Door>
        </div>
      </>
    )

  if (view === 'rules' && admin)
    return (
      <Suspense fallback={<p role="status">Loading the rules…</p>}>
        <MemberRules
          domain={domain}
          uid={uid}
          email={email}
          members={members
            .filter((member) => member.role === 'member')
            .map(({ id, email }) => ({ id, email: String(email) }))}
        />
      </Suspense>
    )

  const words = search.toLowerCase()
  const allTeams = groupByTeam(items)
  // A team disappears with its last item, so fall back to showing them all.
  const chosen = allTeams.some(({ key }) => key === team) ? team : ''
  const shown = groupByTeam(
    items.filter((item) =>
      [item.name, item.description, item.category, item.kind, item.creator]
        .join(' ')
        .toLowerCase()
        .includes(words),
    ),
  ).filter(({ key }) => !chosen || key === chosen)
  const refreshButton = (label: string) => (
    <button
      type="button"
      className={textAction}
      disabled={busy}
      onClick={() => void act(async () => {})}
    >
      {label}
    </button>
  )

  const library = (
    <section className="space-y-4">
      {!view && <h2 className="text-2xl font-semibold">Company library</h2>}
      {adding || editing ? (
        <form key={editing ?? 'new'} className={panel} onSubmit={submit}>
          <h2 className="text-2xl font-semibold">
            {editing ? 'Edit item' : 'Add an agent or skill'}
          </h2>
          <label className="block">
            Name
            <input
              ref={focusField}
              className={input}
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block">
            Description
            <textarea
              className={input}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label className="block">
            Team
            <input
              list="enterprise-teams"
              placeholder="For example, Finance"
              className={input}
              maxLength={80}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
            <datalist id="enterprise-teams">
              {allTeams.map(({ key, name }) => (
                <option key={key} value={name} />
              ))}
            </datalist>
          </label>
          <label className="block">
            Type
            <select
              className={input}
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="agent">Agent</option>
              <option value="skill">Skill</option>
            </select>
          </label>
          <label className="block">
            Package (maximum 256 KiB)
            <input
              key={editing ?? 'new'}
              type="file"
              required={!editing}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <button className={primaryButtonClass} disabled={busy}>
            {editing ? 'Save changes' : 'Upload privately'}
          </button>
          <button
            type="button"
            className={cn(textAction, 'ml-4')}
            onClick={reset}
          >
            Cancel
          </button>
        </form>
      ) : addOff && !demo ? (
        <CompanyOffNote about="Adding items" />
      ) : (
        <button
          type="button"
          className={primaryButtonClass}
          onClick={() => setAdding(true)}
        >
          Add an agent or skill
        </button>
      )}
      <input
        type="search"
        className={input}
        aria-label="Search company library"
        placeholder="Search agents and skills"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {downloadOff && <CompanyOffNote about="Downloads" />}
      <TeamButtons teams={allTeams} chosen={chosen} onChoose={setTeam} />
      {items.length === 0 ? (
        <p>Nothing here yet. Add the first agent or skill for your team.</p>
      ) : (
        shown.length === 0 && <p>Nothing matches your search.</p>
      )}
      <TeamCards
        teams={shown}
        actions={(item) => (
          <>
            {!downloadOff && (
              <button
                type="button"
                className={secondaryButtonClass}
                aria-label={`Download ${item.name}`}
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const current = (
                      await getDocFromServer(doc(org, 'items', item.id))
                    ).data()
                    if (!current) throw new Error('Not found')
                    const file =
                      current.file ??
                      (
                        await getDocFromServer(doc(org, 'files', item.id))
                      ).data()?.file
                    const bytes = Uint8Array.from(
                      (file as Bytes).toUint8Array(),
                    )
                    const url = URL.createObjectURL(
                      new Blob([bytes], {
                        type: 'application/octet-stream',
                      }),
                    )
                    const link = document.createElement('a')
                    link.href = url
                    link.download = current.filename
                    link.click()
                    setTimeout(() => URL.revokeObjectURL(url), 1000)
                  })
                }
              >
                Download
              </button>
            )}
            {(admin || item.owner === uid) && (
              <>
                <button
                  type="button"
                  className={textAction}
                  aria-label={`Edit ${item.name}`}
                  onClick={() => {
                    setEditing(item.id)
                    setName(item.name)
                    setDescription(item.description)
                    setCategory(item.category)
                    setKind(item.kind)
                    setFile(null)
                  }}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className={textAction}
                  aria-label={`Delete ${item.name}`}
                  disabled={busy}
                  onClick={() => {
                    if (confirm('Delete this private item?'))
                      void act(async () => {
                        const batch = writeBatch(db)
                        batch.delete(doc(org, 'items', item.id))
                        if (!demo) batch.delete(doc(org, 'files', item.id))
                        await batch.commit()
                      })
                  }}
                >
                  Delete
                </button>
              </>
            )}
          </>
        )}
      />
      {refreshButton('Refresh library')}
    </section>
  )

  const access = admin && (
    <section className="space-y-4">
      {view ? (
        <p className="text-base text-fg-muted">
          Approve new people and manage who can use this workspace.
        </p>
      ) : (
        <h2 className="text-2xl font-semibold">Employee access</h2>
      )}
      {demo && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            void act(async () => {
              const address = inviteEmail.trim().toLowerCase()
              await setDoc(doc(org, 'invites', address), { email: address })
              setInviteEmail('')
              setMessage(
                'Invitation saved. Share the code below with your coworker.',
              )
            })
          }}
        >
          <label className="block">
            Coworker company email
            <input
              type="email"
              className={input}
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
            />
          </label>
          <button className={primaryButtonClass} disabled={busy}>
            Invite coworker
          </button>
          <p className="break-all text-sm">Invitation code: {domain}</p>
          <p>
            Share this code privately. Invited coworkers must verify their email
            and request access for your approval.
          </p>
        </form>
      )}
      <h3 className="text-lg font-semibold tracking-normal">
        Requests to join
      </h3>
      {requests.length === 0 && (
        <p>No one is waiting. New requests will show up here.</p>
      )}
      <ul className={rows}>
        {requests.map((request) => (
          <li className={row} key={request.id}>
            <Person email={request.email} waiting />
            <div className="flex flex-wrap items-center gap-x-4">
              <button
                type="button"
                className={primaryButtonClass}
                aria-label={`Approve ${request.email}`}
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    const batch = writeBatch(db)
                    batch.set(doc(org, 'members', request.id), {
                      email: request.email,
                      active: true,
                      role: 'member',
                    })
                    batch.delete(doc(org, 'requests', request.id))
                    await batch.commit()
                  })
                }
              >
                Approve
              </button>
              <button
                type="button"
                className={textAction}
                aria-label={`Decline ${request.email}`}
                disabled={busy}
                onClick={() =>
                  void act(() => deleteDoc(doc(org, 'requests', request.id)))
                }
              >
                Decline
              </button>
            </div>
          </li>
        ))}
      </ul>
      {refreshButton('Check for new requests')}
      <h3 className="text-lg font-semibold tracking-normal">
        People with access
      </h3>
      <ul className={rows}>
        {members.map((member) => (
          <li className={row} key={member.id}>
            <Person
              email={member.email}
              detail={
                (member.role === 'admin' ? 'Administrator' : 'Member') +
                (member.id === uid ? ' (you)' : '') +
                (member.active ? '' : ' · Access is off')
              }
            />
            {member.id !== uid && (
              <div className="flex flex-wrap items-center gap-x-4">
                {!demo && (
                  <button
                    type="button"
                    className={textAction}
                    disabled={busy}
                    onClick={() =>
                      void act(() =>
                        updateDoc(doc(org, 'members', member.id), {
                          role: member.role === 'admin' ? 'member' : 'admin',
                        }),
                      )
                    }
                  >
                    {member.role === 'admin'
                      ? 'Make member'
                      : 'Make administrator'}
                  </button>
                )}
                <button
                  type="button"
                  className={textAction}
                  disabled={busy}
                  onClick={() =>
                    void act(() =>
                      updateDoc(doc(org, 'members', member.id), {
                        active: !member.active,
                      }),
                    )
                  }
                >
                  {member.active ? 'Turn off access' : 'Turn on access'}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )

  return (
    <div className="mt-2 space-y-8">
      {demo && (
        <p className="font-semibold text-success-text">
          {company} · Enterprise Demo · {admin ? 'Administrator' : 'Member'}
        </p>
      )}
      {view !== 'access' && library}
      {view !== 'library' && access}
      <p role="status">{message}</p>
    </div>
  )
}

const focusField = (field: HTMLElement | null) => field?.focus()
