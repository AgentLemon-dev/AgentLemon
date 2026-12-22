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
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/ui'
import { EnterpriseBetaNotice } from '@/components/enterprise/EnterpriseBetaNotice'
import RequestDemo from '@/components/RequestDemo'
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

export default function EnterprisePage() {
  const auth = useAuth()
  const { location } = useRoute()
  const params = new URLSearchParams(location.search)
  const user = auth.user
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
          <DemoWorkspace
            key={user.uid + ':' + user.email + ':' + params.get('demo')}
            uid={user.uid}
            email={user.email}
          />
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
      <Workspace
        key={user.uid + ':' + user.email}
        uid={user.uid}
        email={user.email}
        open={workspace}
        setup={setup}
      />
    )
    if (workspace || setup)
      return (
        <PageShell title={workspace ? 'Your workspace' : 'Company setup'}>
          <Link className={textAction} to="/enterprise">
            Back to Enterprise Beta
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
  const [target, setTarget] = useState(workspace)
  return (
    <div className="space-y-4">
      <p>Signed in as {email}</p>
      <form
        className={panel}
        onSubmit={(event) => {
          event.preventDefault()
          setWorkspace(target.trim())
        }}
      >
        <label className="block">
          Invited to a workspace? Enter its invitation code.
          <input
            className={input}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            required
            pattern="[a-zA-Z0-9_-]+"
          />
        </label>
        <button className={primaryButtonClass}>Open workspace</button>
        <button
          type="button"
          className="ml-3 underline"
          onClick={() => {
            setTarget(uid)
            setWorkspace(uid)
          }}
        >
          My demo
        </button>
      </form>
      <DemoAccess
        key={workspace}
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
  open,
  setup,
}: CompanyAccount & { open: boolean; setup: boolean }) {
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
  if (!open)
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

  async function act(work: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try {
      await work()
    } catch {
      setMessage(
        'Request could not be completed. Check your permissions and try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  if (failed)
    return (
      <p role="status">Could not check company setup. Reload to try again.</p>
    )
  if (pending === undefined || challenge === undefined)
    return <p role="status">Checking company setup…</p>
  const pendingNotice = pending && (
    <p role="status">
      Access requested. Waiting for your company administrator’s approval.
    </p>
  )
  if (!open)
    return (
      <>
        {pendingNotice}
        {challenge && (
          <Link to="/enterprise?setup" className={primaryButtonClass}>
            Continue company setup
          </Link>
        )}
        {!pending && (
          <button
            type="button"
            className={challenge ? textAction : primaryButtonClass}
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await setDoc(
                  doc(db, 'enterprise_orgs', domain, 'requests', uid),
                  { email },
                )
              })
            }
          >
            Request workspace access
          </button>
        )}
        {!challenge && (
          <Link to="/enterprise?setup" className={textAction}>
            Register your company
          </Link>
        )}
        {message && <p role="status">{message}</p>}
      </>
    )
  return (
    <>
      {pendingNotice}
      <p className="my-3">Signed in as {email}</p>
      <form
        className={panel}
        onSubmit={(event) => {
          event.preventDefault()
          void act(async () => {
            const token = crypto.randomUUID()
            await setDoc(doc(db, 'enterprise_registrations', uid), {
              domain,
              name: name.trim(),
              challenge: token,
            })
          })
        }}
      >
        <h2 className="text-2xl font-semibold">Register a company</h2>
        <p>
          Company domains must be verified by proving control of their DNS
          records.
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
          Generate verification challenge
        </button>
        {challenge && (
          <div className="break-all text-sm">
            <p>
              Add the following DNS TXT record, then contact AgentLemon
              Enterprise support for verification:
            </p>
            <p>Host: _agentforce-enterprise.{domain}</p>
            <p>Value: agentforce-enterprise={challenge}</p>
            <p>Registration reference: {uid}</p>
          </div>
        )}
      </form>
      <p role="status">{message}</p>
    </>
  )
}

function Repository({
  domain,
  uid,
  email,
  admin,
  demo = false,
}: {
  domain: string
  uid: string
  email: string
  admin: boolean
  demo?: boolean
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
  const [editing, setEditing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('')
  const [kind, setKind] = useState('agent')
  const [file, setFile] = useState<File | null>(null)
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
    setCompany((await getDocFromServer(org)).data()?.name ?? domain)
    setItems(await read('items'))
    if (admin) {
      setRequests(await read('requests'))
      setMembers(await read('members'))
    }
  }, [db, domain, admin, demo])
  useEffect(() => {
    void refresh().catch(() => setMessage('Unable to load your repository.'))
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
    setEditing(null)
    setName('')
    setDescription('')
    setCategory('')
    setKind('agent')
    setFile(null)
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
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
      form.reset()
    })
  }
  return (
    <div className="space-y-6">
      <p className="font-semibold text-success-text">
        {company} · {demo ? 'Enterprise Demo' : 'Private repository'} ·{' '}
        {admin ? 'Administrator' : 'Member'}
      </p>
      <form className={panel} onSubmit={submit}>
        <h2 className="text-2xl font-semibold">
          {editing ? 'Edit item' : 'Upload an agent or skill'}
        </h2>
        <label className="block">
          Name
          <input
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
          Category
          <input
            className={input}
            maxLength={80}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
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
        {editing && (
          <button type="button" className="ml-3 underline" onClick={reset}>
            Cancel
          </button>
        )}
      </form>
      <section className="space-y-3">
        <h2 className="text-2xl font-semibold">Company library</h2>
        <input
          type="search"
          className={input}
          aria-label="Search company library"
          placeholder="Search agents and skills"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          className="text-sm underline"
          disabled={busy}
          onClick={() => void act(async () => {})}
        >
          Refresh library
        </button>
        {items.length === 0 && <p>No private items yet.</p>}
        {items
          .filter((item) =>
            [
              item.name,
              item.description,
              item.category,
              item.kind,
              item.creator,
            ]
              .join(' ')
              .toLowerCase()
              .includes(search.toLowerCase()),
          )
          .map((item) => (
            <article className={panel} key={item.id}>
              <h3 className="text-lg font-semibold tracking-normal">
                {item.name}
              </h3>
              <p className="text-xs">
                {item.kind} · {item.category} · {item.creator} ·{' '}
                {item.createdAt?.toDate().toLocaleDateString()}
              </p>
              <p className="break-words">{item.description}</p>
              <button
                className={primaryButtonClass}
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
                      new Blob([bytes], { type: 'application/octet-stream' }),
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
                    className="ml-3 underline"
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
                    className="ml-3 underline"
                    disabled={busy}
                    onClick={() => {
                      if (confirm('Delete this private item?'))
                        void act(() => deleteDoc(doc(org, 'items', item.id)))
                    }}
                  >
                    Delete
                  </button>
                </>
              )}
            </article>
          ))}
      </section>
      {admin && (
        <section className={panel}>
          <h2 className="text-2xl font-semibold">Employee access</h2>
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
                Share this code privately. Invited coworkers must verify their
                email and request access for your approval.
              </p>
            </form>
          )}
          {requests.map((request) => (
            <div className="flex flex-wrap gap-2" key={request.id}>
              <span>{request.email}</span>
              <button
                className={primaryButtonClass}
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
                className="underline"
                disabled={busy}
                onClick={() =>
                  void act(() => deleteDoc(doc(org, 'requests', request.id)))
                }
              >
                Decline
              </button>
            </div>
          ))}
          {members.map((member) => (
            <div className="flex flex-wrap gap-2" key={member.id}>
              <span>
                {member.email} · {member.role} ·{' '}
                {member.active ? 'Active' : 'Disabled'}
              </span>
              {member.id !== uid && (
                <>
                  <button
                    className="underline"
                    disabled={busy}
                    onClick={() =>
                      void act(() =>
                        updateDoc(doc(org, 'members', member.id), {
                          active: !member.active,
                        }),
                      )
                    }
                  >
                    {member.active ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    className="underline"
                    disabled={busy || demo}
                    onClick={() =>
                      void act(() =>
                        updateDoc(doc(org, 'members', member.id), {
                          role: member.role === 'admin' ? 'member' : 'admin',
                        }),
                      )
                    }
                  >
                    {member.role === 'admin' ? 'Make member' : 'Make admin'}
                  </button>
                </>
              )}
            </div>
          ))}
        </section>
      )}
      <p role="status">{message}</p>
    </div>
  )
}
