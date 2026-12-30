import { BookOpen, Users } from 'lucide-react'
import { useRef, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PageShell } from '@/components/PageShell'
import RequestDemo from '@/components/RequestDemo'
import {
  ArrowIcon,
  cn,
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/ui'
import { Link } from '@/router/Router'
import {
  count,
  Door,
  groupByTeam,
  input,
  Person,
  row,
  rows,
  TeamButtons,
  TeamCards,
  textAction,
} from './workspaceParts'

/** The tour's screens, in order: `/enterprise?tour=<step>`. */
const STEPS = ['home', 'library', 'access', 'finish'] as const
export type TourStep = (typeof STEPS)[number]

/** The step an address asks for. A bare or unknown one starts the tour. */
export const tourStep = (asked: string | null): TourStep =>
  STEPS.find((step) => step === asked) ?? 'home'

const pathTo = (step: TourStep) =>
  step === 'home' ? '/enterprise?tour' : `/enterprise?tour=${step}`

const GUIDE: Record<TourStep, { title: string; text: string }> = {
  home: {
    title: 'Sample company workspace',
    text: 'This is what an administrator sees first. One door opens the agents and skills your team shares, and the other shows who can use them. Pick a door or choose Next.',
  },
  library: {
    title: 'Company library',
    text: 'Everything your team shares, grouped by team. An agent is an AI helper set up for one job. A skill is a set of instructions that teaches an AI how to do a task. Try the search box or a team button.',
  },
  access: {
    title: 'Employee access',
    text: 'Colleagues ask to join with their work email, and nobody gets in until an administrator approves them. Try approving Jordan, or turning off someone’s access.',
  },
  finish: {
    title: 'That’s the tour',
    text: 'You’ve seen the whole workspace: one private library, and control over who can open it.',
  },
}

const sampleItems = [
  {
    id: 'model-reviewer',
    name: 'Financial Model Reviewer',
    category: 'Finance',
    kind: 'agent',
    creator: 'priya@example.com',
    description:
      'Checks a spreadsheet model for broken formulas, odd assumptions and missing sources.',
  },
  {
    id: 'board-memo',
    name: 'Board Memo Editor',
    category: 'Finance',
    kind: 'skill',
    creator: 'sam@example.com',
    description:
      'Turns rough notes into a one-page board memo in the company’s own style.',
  },
  {
    id: 'new-hire',
    name: 'New Hire Briefing',
    category: 'People',
    kind: 'skill',
    creator: 'alex@example.com',
    description:
      'Writes a first-week plan for a new colleague from their role and team.',
  },
  {
    id: 'policy-helper',
    name: 'Policy Question Helper',
    category: 'People',
    kind: 'agent',
    creator: 'alex@example.com',
    description:
      'Answers questions about time off and expenses, and points to the policy it used.',
  },
  {
    id: 'call-notes',
    name: 'Customer Call Summary',
    category: 'Sales',
    kind: 'skill',
    creator: 'sam@example.com',
    description:
      'Turns call notes into next steps, open questions and a follow-up email.',
  },
]

type SamplePerson = { email: string; admin?: boolean; active: boolean }

const samplePeople: SamplePerson[] = [
  { email: 'alex@example.com', admin: true, active: true },
  { email: 'priya@example.com', active: true },
  { email: 'sam@example.com', active: true },
]

/**
 * A walkthrough of a company workspace that anyone can open, signed in or not.
 * The data is made up and lives in this file. Changes stay in this tab's
 * memory: nothing is read from or saved to the database, and files can be
 * neither uploaded nor downloaded.
 */
export function EnterpriseTour({ step }: { step: TourStep }) {
  const [people, setPeople] = useState(samplePeople)
  const [requests, setRequests] = useState([
    'jordan@example.com',
    'casey@example.com',
  ])
  const index = STEPS.indexOf(step)
  const guide = GUIDE[step]

  return (
    <PageShell title={guide.title} wide>
      <section
        aria-label="Tour guide"
        className="mb-8 space-y-4 rounded-2xl border border-line bg-surface-2 p-5"
      >
        <p className="font-semibold text-fg-muted">
          Step {index + 1} of {STEPS.length} · Made-up company, nothing is saved
        </p>
        <p className="max-w-[44em] text-base">{guide.text}</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {index > 0 && (
            <Link
              to={pathTo(STEPS[index - 1])}
              className={secondaryButtonClass}
            >
              Back
            </Link>
          )}
          {index < STEPS.length - 1 && (
            <Link to={pathTo(STEPS[index + 1])} className={primaryButtonClass}>
              Next <ArrowIcon />
            </Link>
          )}
          <Link to="/enterprise" className={textAction}>
            Leave the tour
          </Link>
        </div>
      </section>
      {step === 'home' && (
        <TourHome
          active={people.filter((person) => person.active).length}
          waiting={requests.length}
        />
      )}
      {step === 'library' && <TourLibrary />}
      {step === 'access' && (
        <TourAccess
          people={people}
          requests={requests}
          onAnswer={(email, approved) => {
            setRequests(requests.filter((other) => other !== email))
            if (approved) setPeople([...people, { email, active: true }])
          }}
          onToggle={(email) =>
            setPeople(
              people.map((person) =>
                person.email === email
                  ? { ...person, active: !person.active }
                  : person,
              ),
            )
          }
        />
      )}
      {step === 'finish' && <TourFinish />}
    </PageShell>
  )
}

function TourHome({ active, waiting }: { active: number; waiting: number }) {
  const icon = {
    className: 'size-12 md:size-16',
    strokeWidth: 1.5,
    'aria-hidden': true,
  }
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <Door
        to={pathTo('library')}
        title="Company library"
        icon={<BookOpen {...icon} />}
        className="bg-accent text-accent-ink"
      >
        {count(sampleItems.length, 'agent or skill', 'agents and skills')} your
        team shares.
      </Door>
      <Door
        to={pathTo('access')}
        title="Employee access"
        icon={<Users {...icon} />}
        className="bg-surface text-fg"
        badge={waiting > 0 && `${waiting} waiting`}
      >
        {count(active, 'person', 'people')}
        {waiting > 0
          ? `, plus ${count(waiting, 'request', 'requests')} to join.`
          : ' can use this workspace.'}
      </Door>
    </div>
  )
}

function TourLibrary() {
  const [search, setSearch] = useState('')
  const [team, setTeam] = useState('')
  const words = search.toLowerCase()
  const shown = groupByTeam(
    sampleItems.filter((item) =>
      [item.name, item.description, item.category, item.kind, item.creator]
        .join(' ')
        .toLowerCase()
        .includes(words),
    ),
  ).filter(({ key }) => !team || key === team)

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          className={primaryButtonClass}
          aria-describedby="tour-files-off"
          disabled
        >
          Add an agent or skill
        </button>
        <p id="tour-files-off" className="text-fg-muted">
          Adding and downloading are turned off in this tour.
        </p>
      </div>
      <input
        type="search"
        className={input}
        aria-label="Search company library"
        placeholder="Search agents and skills"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <TeamButtons
        teams={groupByTeam(sampleItems)}
        chosen={team}
        onChoose={setTeam}
      />
      {shown.length === 0 && <p role="status">Nothing matches your search.</p>}
      <TeamCards
        teams={shown}
        actions={(item) => (
          <button
            type="button"
            className={secondaryButtonClass}
            aria-label={`Download ${item.name}`}
            aria-describedby="tour-files-off"
            disabled
          >
            Download
          </button>
        )}
      />
    </section>
  )
}

function TourAccess({
  people,
  requests,
  onAnswer,
  onToggle,
}: {
  people: SamplePerson[]
  requests: string[]
  onAnswer: (email: string, approved: boolean) => void
  onToggle: (email: string) => void
}) {
  const [message, setMessage] = useState('')
  // The pressed button leaves with its row, so hand focus to the heading.
  const heading = useRef<HTMLHeadingElement>(null)
  function answer(email: string, approved: boolean) {
    onAnswer(email, approved)
    setMessage(`${email} was ${approved ? 'approved' : 'declined'}.`)
    heading.current?.focus({ preventScroll: true })
  }
  return (
    <section className="space-y-4">
      <h2
        ref={heading}
        tabIndex={-1}
        className="text-lg font-semibold tracking-normal outline-none"
      >
        Requests to join
      </h2>
      <p role="status" className="empty:hidden">
        {message}
      </p>
      {requests.length === 0 && (
        <p>No one is waiting. New requests will show up here.</p>
      )}
      <ul className={rows}>
        {requests.map((email) => (
          <li className={row} key={email}>
            <Person email={email} waiting />
            <div className="flex flex-wrap items-center gap-x-4">
              <button
                type="button"
                className={primaryButtonClass}
                aria-label={`Approve ${email}`}
                onClick={() => answer(email, true)}
              >
                Approve
              </button>
              <button
                type="button"
                className={textAction}
                aria-label={`Decline ${email}`}
                onClick={() => answer(email, false)}
              >
                Decline
              </button>
            </div>
          </li>
        ))}
      </ul>
      <h2 className="text-lg font-semibold tracking-normal">
        People with access
      </h2>
      <ul className={rows}>
        {people.map(({ email, admin, active }) => (
          <li className={row} key={email}>
            <Person
              email={email}
              detail={
                (admin ? 'Administrator (you)' : 'Member') +
                (active ? '' : ' · Access is off')
              }
            />
            {!admin && (
              <button
                type="button"
                className={textAction}
                aria-label={`${active ? 'Turn off' : 'Turn on'} access for ${email}`}
                onClick={() => onToggle(email)}
              >
                {active ? 'Turn off access' : 'Turn on access'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function TourFinish() {
  const auth = useAuth()
  const book = useRef<HTMLButtonElement>(null)
  const [booking, setBooking] = useState(false)
  const choice =
    'flex flex-col items-start gap-3 rounded-2xl border border-line bg-surface p-5'
  return (
    <>
      <h2 className="text-2xl font-semibold">Where to go next</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <section className={choice}>
          <h3 className="text-lg font-semibold tracking-normal">
            Try it with your own files
          </h3>
          <p className="text-base">
            Open a private demo workspace. You need a work email for this one.
          </p>
          <Link
            to="/enterprise?demo"
            className={cn(primaryButtonClass, 'mt-auto')}
          >
            Try a demo workspace
          </Link>
        </section>
        <section className={choice}>
          <h3 className="text-lg font-semibold tracking-normal">
            Set up your company
          </h3>
          <p className="text-base">
            Register with your work email and open your real workspace.
          </p>
          {auth.status === 'signed-out' ? (
            <button
              type="button"
              className={cn(secondaryButtonClass, 'mt-auto')}
              onClick={() =>
                auth.openSignIn({
                  mode: 'sign-up',
                  reason: 'Register using your company email.',
                })
              }
            >
              Register your company
            </button>
          ) : (
            <Link
              to="/enterprise"
              className={cn(secondaryButtonClass, 'mt-auto')}
            >
              Go to Enterprise Beta
            </Link>
          )}
        </section>
        <section className={choice}>
          <h3 className="text-lg font-semibold tracking-normal">
            Talk to a person
          </h3>
          <p className="text-base">
            Ask us to show you around and answer your questions.
          </p>
          <button
            ref={book}
            type="button"
            className={cn(secondaryButtonClass, 'mt-auto')}
            aria-haspopup="dialog"
            onClick={() => setBooking(true)}
          >
            Book a walkthrough
          </button>
        </section>
      </div>
      <RequestDemo
        open={booking}
        onClosed={() => {
          setBooking(false)
          book.current?.focus()
        }}
      />
    </>
  )
}
