import { useCallback, useEffect, useState } from 'react'
import {
  isMemberFeature,
  MEMBER_FEATURES,
  type MemberFeature,
} from '@/lib/memberRules'
import { cn, secondaryButtonClass } from '@/components/ui'
import { getFirebaseServices } from '@/lib/firebase'
import {
  listPublicItems,
  listRuleChanges,
  offForPerson,
  setMemberRule,
  takeDown,
  watchMemberRules,
  watchPersonRules,
  type PersonRules,
  type PublicItem,
  type RuleChange,
} from '@/services/memberRules'
import { input, row, rows, textAction } from './workspaceParts'

const heading = 'text-lg font-semibold tracking-normal'
const groups = [...new Set(MEMBER_FEATURES.map(({ group }) => group))]
const nameOf = (rule: string) =>
  isMemberFeature(rule)
    ? MEMBER_FEATURES.find(({ id }) => id === rule)!.name
    : rule
const KIND = { agents: 'Agent', skills: 'Skill', councils: 'Council' }

/** The administrator's switches, the record of changes, and take-downs. */
export default function MemberRules({
  domain,
  uid,
  email,
  members,
}: {
  domain: string
  uid: string
  email: string
  /** Everyone with a workspace account who is not an administrator. */
  members: { id: string; email: string }[]
}) {
  const { db } = getFirebaseServices()
  const [company, setCompany] = useState<MemberFeature[]>()
  // Whose rules are shown: a member's id, or '' for everyone.
  const [person, setPerson] = useState('')
  const [own, setOwn] = useState<{ id: string; rules: PersonRules }>()
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState<MemberFeature>()
  const [message, setMessage] = useState('')
  const [changes, setChanges] = useState<RuleChange[]>()

  useEffect(
    () => watchMemberRules(db, domain, setCompany, () => setFailed(true)),
    [db, domain],
  )
  useEffect(() => {
    if (person)
      return watchPersonRules(
        db,
        domain,
        person,
        (rules) => setOwn({ id: person, rules }),
        () => setFailed(true),
      )
  }, [db, domain, person])
  const emailOf = (id: string) =>
    members.find((member) => member.id === id)?.email
  const shown = person ? emailOf(person) : undefined
  const off = !person
    ? company
    : company && own?.id === person
      ? offForPerson(company, own.rules)
      : undefined
  const loadChanges = useCallback(
    () =>
      listRuleChanges(db, domain).then(setChanges, () =>
        setMessage('Could not load the change record. Reload to try again.'),
      ),
    [db, domain],
  )
  useEffect(() => void loadChanges(), [loadChanges])

  async function flip(rule: MemberFeature, allowed: boolean) {
    setSaving(rule)
    setMessage('')
    try {
      await setMemberRule(db, domain, { uid, email }, rule, allowed, person)
      setMessage(
        `${nameOf(rule)}: ${allowed ? 'on' : 'off'} for ${shown ?? 'members'}.`,
      )
      await loadChanges()
    } catch {
      setMessage('Could not save that change. Try again.')
    } finally {
      setSaving(undefined)
    }
  }

  if (failed)
    return <p role="status">Could not load the rules. Reload to try again.</p>
  if (!company) return <p role="status">Loading the rules…</p>
  return (
    <div className="space-y-8">
      <div className="space-y-2 text-base text-fg-muted">
        <p>
          Turn off anything members shouldn’t do. The rules cover everyone who
          signs in with an @{domain} email, even if they haven’t joined this
          workspace. Administrators can always do everything.
        </p>
        <p>
          The rules can’t reach someone who signs out or uses a personal
          account. They can still see public pages, like any visitor.
        </p>
      </div>
      <label className="block text-base font-semibold">
        Rules for
        <select
          className={input}
          value={person}
          disabled={saving !== undefined}
          onChange={(event) => {
            setPerson(event.target.value)
            setMessage('')
          }}
        >
          <option value="">Everyone</option>
          {members.map(({ id, email }) => (
            <option key={id} value={id}>
              {email}
            </option>
          ))}
        </select>
        <span className="mt-2 block font-normal text-fg-muted">
          {shown
            ? `Only ${shown} is affected. Anything you don’t change here follows the rules for everyone.`
            : 'Pick a member to give them different rules. Only people who joined the workspace are listed.'}
        </span>
      </label>
      <p role="status" className="min-h-6 text-base font-semibold">
        {message}
      </p>
      {!off && <p>Loading the rules…</p>}
      {(off ? groups : []).map((group) => (
        <section key={group} className="space-y-1">
          <h2 className={heading}>{group}</h2>
          <ul className={rows}>
            {MEMBER_FEATURES.filter((entry) => entry.group === group).map(
              ({ id, name, help }) => {
                const allowed = !off!.includes(id)
                const differs =
                  person !== '' && company.includes(id) === allowed
                return (
                  <li key={id} className="flex items-center gap-4 py-4">
                    <span className="min-w-0 flex-1">
                      <span
                        id={`rule-${id}`}
                        className="block text-base font-semibold"
                      >
                        {name}
                      </span>
                      <span id={`help-${id}`} className="text-fg-muted">
                        {help}
                      </span>
                      {differs && (
                        <span className="mt-1 block text-sm font-semibold">
                          Different from everyone, who has this{' '}
                          {allowed ? 'off' : 'on'}.
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={allowed}
                      aria-labelledby={`rule-${id}`}
                      aria-describedby={`help-${id}`}
                      disabled={saving !== undefined}
                      onClick={() => void flip(id, !allowed)}
                      className="flex min-h-11 shrink-0 items-center gap-2 rounded-full text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-fg"
                    >
                      <span aria-hidden="true" className="w-7 text-right">
                        {allowed ? 'On' : 'Off'}
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'flex h-7 w-12 items-center rounded-full border border-fg/60 p-0.5',
                          allowed ? 'justify-end bg-accent' : 'bg-surface-2',
                        )}
                      >
                        <span
                          data-r="control"
                          className={cn(
                            'size-5 rounded-full',
                            allowed ? 'bg-accent-ink' : 'bg-fg-muted',
                          )}
                        />
                      </span>
                    </button>
                  </li>
                )
              },
            )}
          </ul>
        </section>
      ))}
      <MembersPublicItems members={members} />
      <section className="space-y-1">
        <h2 className={heading}>Recent changes</h2>
        {changes?.length === 0 && <p>No rule has been changed yet.</p>}
        <ul className={rows}>
          {changes?.map(({ id, rule, allowed, email, person, at }) => (
            <li key={id} className="py-3">
              <span className="block text-base">
                {nameOf(rule)} turned {allowed ? 'on' : 'off'}
                {person && ` for ${emailOf(person) ?? 'one person'}`}
              </span>
              <span className="text-sm break-words text-fg-muted">
                {[email, at?.toLocaleString()].filter(Boolean).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function MembersPublicItems({
  members,
}: {
  members: { id: string; email: string }[]
}) {
  const { db } = getFirebaseServices()
  const [items, setItems] = useState<(PublicItem & { email: string })[]>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  async function run(work: () => Promise<void>, problem: string) {
    setBusy(true)
    setMessage('')
    try {
      await work()
    } catch {
      setMessage(problem)
    } finally {
      setBusy(false)
    }
  }
  const load = () =>
    run(async () => {
      const lists = []
      for (const { id, email } of members)
        lists.push(
          (await listPublicItems(db, id)).map((item) => ({ ...item, email })),
        )
      setItems(lists.flat())
    }, 'Could not load the list. Try again.')

  return (
    <section className="space-y-2">
      <h2 className={heading}>Members’ public items</h2>
      <p className="text-base text-fg-muted">
        Turning off publishing leaves earlier items up. Take one down here and
        it becomes private to the member. Copies other people saved can’t be
        recalled. This lists people who joined the workspace.
      </p>
      {items === undefined ? (
        <button
          type="button"
          className={secondaryButtonClass}
          disabled={busy}
          onClick={() => void load()}
        >
          {busy ? 'Loading…' : 'Show public items'}
        </button>
      ) : (
        items.length === 0 && <p>Members have no public items.</p>
      )}
      <ul className={rows}>
        {items?.map((item) => (
          <li key={item.source + item.id} className={row}>
            <span className="min-w-0 flex-[1_1_14rem]">
              <span className="block text-base font-semibold break-words">
                {item.name}
              </span>
              <span className="text-sm break-words text-fg-muted">
                {KIND[item.source]} · {item.email}
              </span>
            </span>
            <button
              type="button"
              className={textAction}
              aria-label={`Take down ${item.name}`}
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    `Take “${item.name}” off the public site? ${item.email} keeps it as a private item.`,
                  )
                )
                  void run(async () => {
                    await takeDown(db, item)
                    setItems((all) => all?.filter((other) => other !== item))
                    setMessage(
                      `${item.name} is private now. It leaves the public pages after the next site update, usually within an hour.`,
                    )
                  }, 'Could not take it down. Try again.')
              }}
            >
              Take down
            </button>
          </li>
        ))}
      </ul>
      <p role="status">{message}</p>
    </section>
  )
}
