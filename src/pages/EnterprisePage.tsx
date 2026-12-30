import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  Bytes,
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
import { BookOpen, Users } from 'lucide-react'
import RequestDemo from '@/components/RequestDemo'
import {
  DNS_LABEL,
  dnsHost,
  dnsValue,
  isPersonalEmailDomain,
} from '@/lib/enterpriseVerification'
import { getFirebaseServices } from '@/lib/firebase'

const input = 'w-full rounded-xl border border-line bg-surface-2 p-2'
const panel = 'space-y-3 rounded-2xl border border-line/55 bg-surface-2 p-4'

const sampleLibrary = [
  { name: 'Board Memo Editor', kind: 'skill', label: 'Skill' },
  { name: 'Financial Model Reviewer', kind: 'agent', label: 'Agent' },
  { name: 'New Hire Briefing', kind: 'skill', label: 'Skill' },
] as const

const textAction =
  'inline-flex min-h-11 items-center text-sm font-semibold text-fg underline underline-offset-4 hover:text-accent-fg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-fg'

function EnterpriseLanding({ children }: { children?: ReactNode }) {
  const auth = useAuth()
  const signedOut = auth.status === 'signed-out'
  const walkthrough = useRef<HTMLButtonElement>(null)
  const [walkthroughOpen, setWalkthroughOpen] = useState(false)

  return (
    <main className="flex-1">
      <div className={cn(homeWrap, 'pt-6 pb-14 md:pt-10 md:pb-24')}>
        <div className="mb-8 flex min-h-14 justify-end border-b border-line/55 pb-3 md:mb-14">
          {signedOut && (
            <button
              type="button"
              className={textAction}
              onClick={() =>
                auth.openSignIn({ reason: 'Sign in using your company email.' })
              }
            >
              Employee sign in
            </button>
          )}
          {auth.status === 'signed-in' && (
            <span className="self-center break-all text-sm text-fg-muted">
              {auth.user?.email}
            </span>
          )}
        </div>

        <div className="grid items-center gap-10 md:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16">
          <div className="relative flex min-w-0 flex-col items-start gap-5">
            <p className="eyebrow text-accent-fg">Enterprise Beta</p>
            <EnterpriseBetaNotice />
            <h1
              tabIndex={-1}
              className="text-[clamp(2.25rem,5vw,4rem)] leading-[1.06] font-semibold tracking-[-0.03em] text-balance outline-none"
            >
              A private library for your team’s AI agents and skills
            </h1>
            <p className="max-w-[30em] text-lg leading-relaxed text-pretty text-fg-muted">
              Give colleagues one place to find, download, and reuse the tools
              your team builds.
            </p>

            {signedOut ? (
              <div className="mt-1">
                <Link
                  to="/enterprise?demo"
                  className={primaryButtonClass}
                  aria-describedby="enterprise-demo-requirement"
                >
                  Try a demo workspace
                  <ArrowIcon />
                </Link>
                <p
                  id="enterprise-demo-requirement"
                  className="mt-2 text-sm text-fg-muted"
                >
                  Requires a verified work email
                </p>
              </div>
            ) : (
              children
            )}

            <div className="flex flex-wrap gap-x-6">
              {auth.status === 'signed-in' && (
                <Link className={textAction} to="/enterprise?demo">
                  Try a demo workspace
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
              {signedOut && (
                <button
                  type="button"
                  className={textAction}
                  onClick={() =>
                    auth.openSignIn({
                      mode: 'sign-up',
                      reason: 'Register using your company email.',
                    })
                  }
                >
                  Register your company
                </button>
              )}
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
type WorkspaceView = 'home' | 'library' | 'access'
type WorkspaceInfo = { uid: string; name: string; admin: boolean }

const libraryPath = '/enterprise?workspace=library'
const accessPath = '/enterprise?workspace=access'

export default function EnterprisePage() {
  const auth = useAuth()
  const { location } = useRoute()
  const params = new URLSearchParams(location.search)
  const user = auth.user
  const [loadedInfo, setInfo] = useState<WorkspaceInfo>()
  const info = loadedInfo?.uid === user?.uid ? loadedInfo : undefined
  const asked = params.get('workspace')
  const view: WorkspaceView =
    asked === 'library' || asked === 'access' ? asked : 'home'

  // The router treats a new query string as the same page, so moving between
  // the workspace screens has to announce the new heading here.
  const lastView = useRef(view)
  useEffect(() => {
    if (lastView.current === view) return
    lastView.current = view
    window.scrollTo(0, 0)
    document
      .querySelector<HTMLElement>('main h1')
      ?.focus({ preventScroll: true })
  }, [view])

  const restoring = <p role="status">Restoring session…</p>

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
              Register company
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
  const setup = params.has('setup')
  let actions: ReactNode
  if (auth.status === 'restoring') actions = restoring
  else if (user && !user.emailVerified) actions = <VerifyEmail />
  else if (user) {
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
    if (workspace || setup) {
      const title = !workspace
        ? 'Company setup'
        : view === 'library'
          ? 'Company library'
          : view === 'access'
            ? 'Employee access'
            : info
              ? `${info.name} workspace`
              : 'Your workspace'
      const inside = workspace && view !== 'home' && info?.admin
      return (
        <PageShell title={title} wide={workspace && view !== 'access'}>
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
    return <CompanySetup uid={uid} email={email} domain={domain} open={setup} />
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
}: CompanyAccount & { domain: string; open: boolean }) {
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
  if (isPersonalEmailDomain(domain))
    return (
      <p role="status">
        You’re signed in with a personal email. Sign out, then sign in with your
        work email to set up your company.
      </p>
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
      const attachment = file
        ? {
            filename: file.name,
            file: Bytes.fromUint8Array(
              new Uint8Array(await file.arrayBuffer()),
            ),
          }
        : {}
      if (editing)
        await updateDoc(doc(org, 'items', editing), {
          ...fields,
          ...attachment,
        })
      else
        await setDoc(doc(collection(org, 'items')), {
          ...fields,
          ...attachment,
          owner: uid,
          creator: email,
          createdAt: serverTimestamp(),
        })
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
        <div className="grid gap-5 md:grid-cols-2">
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
        </div>
      </>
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
      {allTeams.length > 1 && (
        <div
          role="group"
          aria-label="Show a team"
          className="flex flex-wrap gap-2"
        >
          {[{ key: '', name: 'All teams' }, ...allTeams].map(
            ({ key, name }) => (
              <button
                key={key}
                type="button"
                aria-pressed={key === chosen}
                className={cn(
                  'min-h-11 max-w-full rounded-full border border-line px-4 text-sm font-semibold break-words',
                  key === chosen
                    ? 'bg-accent text-accent-ink'
                    : 'bg-surface text-fg',
                )}
                onClick={() => setTeam(key)}
              >
                {name}
              </button>
            ),
          )}
        </div>
      )}
      {items.length === 0 ? (
        <p>Nothing here yet. Add the first agent or skill for your team.</p>
      ) : (
        shown.length === 0 && <p>Nothing matches your search.</p>
      )}
      {shown.map(({ key, name, items }) => (
        <section
          key={key}
          aria-labelledby={`team-${key}`}
          className="space-y-3 pt-4"
        >
          <h3
            id={`team-${key}`}
            className="text-xl font-semibold tracking-normal break-words"
          >
            {name}{' '}
            <span className="text-sm font-normal text-fg-muted">
              {count(items.length, 'item', 'items')}
            </span>
          </h3>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4">
            {items.map((item) => (
              <li
                className="flex min-w-0 flex-col gap-2 rounded-2xl border border-line bg-surface p-5"
                key={item.id}
              >
                <p className="flex items-center gap-2 text-fg-muted">
                  <KindDots kind={item.kind === 'skill' ? 'skill' : 'agent'} />
                  {item.kind === 'skill' ? 'Skill' : 'Agent'}
                </p>
                <h4 className="text-lg font-semibold tracking-normal break-words">
                  {item.name}
                </h4>
                <p className="line-clamp-4 text-base break-words">
                  {item.description}
                </p>
                <p className="text-xs break-words text-fg-muted">
                  {[item.creator, item.createdAt?.toDate().toLocaleDateString()]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <div className="mt-auto flex flex-wrap items-center gap-x-4 pt-2">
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
                        const bytes = Uint8Array.from(
                          (current.file as Bytes).toUint8Array(),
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
                            void act(() =>
                              deleteDoc(doc(org, 'items', item.id)),
                            )
                        }}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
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

const rows = 'divide-y divide-line/55 border-y border-line/55 empty:hidden'
const row = 'flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-4'

/**
 * Items by team, both A to Z, with the ones that name no team last. "finance"
 * and "Finance" are one team.
 */
function groupByTeam<T extends DocumentData>(items: T[]) {
  const teams = new Map<string, { key: string; name: string; items: T[] }>()
  const sorted = [...items].sort((a, b) =>
    String(a.name).localeCompare(String(b.name)),
  )
  for (const item of sorted) {
    const text = String(item.category ?? '').trim()
    const name = text.charAt(0).toUpperCase() + text.slice(1)
    const key = name.toLowerCase() || 'no-team'
    const team = teams.get(key) ?? { key, name: name || 'No team', items: [] }
    team.items.push(item)
    teams.set(key, team)
  }
  return [...teams.values()].sort(
    (a, b) =>
      Number(a.key === 'no-team') - Number(b.key === 'no-team') ||
      a.name.localeCompare(b.name),
  )
}

const focusField = (field: HTMLElement | null) => field?.focus()

const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

function Door({
  to,
  title,
  icon,
  badge,
  className,
  children,
}: {
  to: string
  title: string
  icon: ReactNode
  badge?: ReactNode
  className: string
  children: ReactNode
}) {
  return (
    <Link
      to={to}
      className={cn(
        'flex min-h-56 flex-col justify-between gap-6 rounded-2xl border border-line p-6 transition duration-200 hover:-translate-y-0.5 hover:shadow-lift focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-fg md:min-h-96 md:p-9',
        className,
      )}
    >
      <span className="flex items-start justify-between gap-3">
        {icon}
        {badge && (
          <span className="rounded-full bg-fg px-3 py-1 text-sm font-semibold text-surface">
            {badge}
          </span>
        )}
      </span>
      <span className="flex flex-col gap-2">
        <span className="text-2xl font-semibold tracking-[-0.02em] md:text-4xl">
          {title}
        </span>
        <span className="text-base">{children}</span>
        <span className="text-base font-semibold underline underline-offset-4">
          Open
        </span>
      </span>
    </Link>
  )
}

function Person({
  email,
  detail,
  waiting = false,
}: {
  email: string
  detail?: string
  waiting?: boolean
}) {
  return (
    <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-3">
      <span
        aria-hidden="true"
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-full text-base font-semibold',
          waiting ? 'bg-accent text-accent-ink' : 'bg-surface-2 text-fg',
        )}
      >
        {email.charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0">
        <span className="block text-base font-semibold break-all">{email}</span>
        {detail && <span className="text-fg-muted">{detail}</span>}
      </span>
    </div>
  )
}
