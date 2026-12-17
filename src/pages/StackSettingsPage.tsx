import '@/theme/stacks.css'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { PageHold } from '@/components/PageShell'
import RequireAccount from '@/components/RequireAccount'
import {
  LiveRegion,
  readStatus,
  stackColor,
  StackTile,
  undetectableNote,
} from '@/components/stacks/parts'
import { isCouncil, useNow, useStacks } from '@/components/stacks/useStacks'
import { cn, CopyButton, primaryButtonClass } from '@/components/ui'
import {
  addRule,
  APP_LABELS,
  buildStackBrief,
  CAPABILITY_LABELS,
  isDetectable,
  removeRule,
  ruleLabel,
  rulesFor,
  STACK_APPS,
  STACK_CAPABILITIES,
  STACK_COLORS,
  STACK_NAME_MAX,
  updateStack,
} from '@/lib/stacks'
import { StackShareSwitch } from '@/components/stacks/StackShareSwitch'
import { usePublicStacks } from '@/components/stacks/usePublicStacks'
import { PinnedItems, usePinsDoc } from '@/components/stacks/PinnedItems'
import { pinnedBriefText } from '@/lib/stackPins'
import { Link, useRoute } from '@/router/Router'
import { SITE_ORIGIN } from '@/services/connectorConfig'
import type {
  RuleWhen,
  Stack,
  StackApp,
  StackCapability,
  StackColor,
  StacksDoc,
} from '@/types/stack'

const sameWhen = (a: RuleWhen, b: RuleWhen) =>
  JSON.stringify(a) === JSON.stringify(b)

/** The rule toggles offered for one stack. */
function ruleChoices(doc: StacksDoc, stack: Stack, app: StackApp) {
  const choices: RuleWhen[] = []
  if (app !== 'other') choices.push({ saved_from: app })
  for (const kind of ['skill', 'agent', 'council'] as const)
    choices.push({ kind })
  for (const needs of STACK_CAPABILITIES) choices.push({ needs })
  // Tag rules and any other rule already sending items here.
  for (const rule of rulesFor(doc, stack.id))
    if (!choices.some((when) => sameWhen(when, rule.when)))
      choices.push(rule.when)
  return choices
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="rounded-3xl bg-surface p-5">
      <h2 id={id} className="text-base font-semibold text-fg">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  )
}

function SettingsScreen({ id }: { id: string }) {
  const state = useStacks()
  const pins = usePinsDoc()
  const sharing = usePublicStacks(state.doc, pins.doc)
  const now = useNow()
  const { go } = useRoute()
  const stack = state.doc?.stacks.find((entry) => entry.id === id)
  const [name, setName] = useState('')
  const [app, setApp] = useState<StackApp>('claude')
  const [color, setColor] = useState<StackColor>('orange')
  const [capabilities, setCapabilities] = useState<StackCapability[]>([])
  const [rules, setRules] = useState<RuleWhen[]>([])
  const [tag, setTag] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const nameId = useId()
  const appId = useId()

  // Fill the form once the stack has loaded.
  useEffect(() => {
    if (!stack || !state.doc || loadedFor === stack.id) return
    setName(stack.name)
    setApp(stack.app)
    setColor(stack.color)
    setCapabilities(stack.capabilities)
    setRules(rulesFor(state.doc, stack.id).map(({ when }) => when))
    setLoadedFor(stack.id)
  }, [stack, state.doc, loadedFor])

  if (state.status === 'loading') return <PageHold />
  if (state.status === 'error' || !state.doc || !stack)
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <div className="glass rounded-3xl p-6 sm:p-8">
          <Link
            to="/stacks"
            className="inline-flex items-center gap-1 text-sm font-medium text-fg"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Stacks
          </Link>
          <h1
            tabIndex={-1}
            className="mt-3 text-4xl font-semibold tracking-[-0.02em] text-fg outline-none"
          >
            Stack not found
          </h1>
          <p className="mt-3 text-sm text-fg">
            {state.error ??
              `There is no stack called "${id}". It may have been deleted.`}
          </p>
        </div>
      </main>
    )

  const doc = state.doc
  const draft: Stack = {
    ...stack,
    name: name.trim() || stack.name,
    app,
    color,
    capabilities,
  }
  const councils = state.items.filter(isCouncil)
  const brief =
    buildStackBrief(doc, stack.id, state.items, councils) +
    pinnedBriefText(pins.doc, stack.id)
  const choices = ruleChoices(doc, stack, app)
  const tags = [...new Set(state.items.flatMap(({ tags }) => tags))].sort()
  const note = undetectableNote({ app })
  const projectText = `${brief}\n\nThis list comes from AgentLemon (${SITE_ORIGIN}/stacks). The items are the user's own; ask them to paste an item's full text when you need it.`

  async function save() {
    setSaving(true)
    const current = rulesFor(doc, stack!.id)
    await state.apply(
      (base) => {
        let next = updateStack(
          base,
          stack!.id,
          { name: name.trim(), app, color, capabilities },
          new Date(),
        )
        for (const rule of current)
          if (!rules.some((when) => sameWhen(when, rule.when)))
            next = removeRule(next, rule.id, new Date())
        for (const when of rules)
          if (!current.some((rule) => sameWhen(rule.when, when)))
            next = addRule(next, when, stack!.id, new Date())
        return next
      },
      [],
      `Saved the ${name.trim()} stack`,
    )
    setSaving(false)
  }

  async function remove() {
    if (await state.deleteStack(stack!.id)) go('/stacks')
  }

  const toggle = <T,>(list: T[], value: T, same = (a: T, b: T) => a === b) =>
    list.some((entry) => same(entry, value))
      ? list.filter((entry) => !same(entry, value))
      : [...list, value]

  const inputClass =
    'mt-1.5 h-11 w-full rounded-xl border border-line bg-page px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent-fg'

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-10 pb-24 sm:px-6 sm:pt-14">
      <LiveRegion text={state.announcement} />
      <Link
        to="/stacks"
        className="inline-flex items-center gap-1 rounded-full text-sm font-medium text-fg hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Stacks
      </Link>
      <header className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <StackTile stack={draft} size="lg" />
          <div>
            <h1
              tabIndex={-1}
              className="text-4xl font-semibold tracking-[-0.02em] text-fg outline-none"
            >
              {draft.name}
            </h1>
            <p className="text-sm text-fg-muted">{readStatus(stack, now)}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={save}
          disabled={saving || !name.trim()}
          className={primaryButtonClass}
        >
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </header>
      {state.problem && (
        <p
          role="alert"
          className="mt-4 rounded-2xl bg-surface-2 px-4 py-3 text-sm text-danger-text"
        >
          {state.problem}
        </p>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Section title="Basics">
            <label
              htmlFor={nameId}
              className="block text-sm font-medium text-fg"
            >
              Name
            </label>
            <input
              id={nameId}
              value={name}
              maxLength={STACK_NAME_MAX}
              onChange={(event) => setName(event.target.value)}
              className={inputClass}
            />
            <label
              htmlFor={appId}
              className="mt-4 block text-sm font-medium text-fg"
            >
              AI app
            </label>
            <select
              id={appId}
              value={app}
              onChange={(event) => setApp(event.target.value as StackApp)}
              className={inputClass}
            >
              {STACK_APPS.map((option) => (
                <option key={option} value={option}>
                  {APP_LABELS[option]}
                </option>
              ))}
            </select>
            {note && <p className="mt-2 text-xs text-fg-muted">{note}</p>}
            <fieldset className="mt-4">
              <legend className="text-sm font-medium text-fg">Color</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {STACK_COLORS.map((option) => (
                  <label
                    key={option}
                    className={cn(
                      'grid size-10 cursor-pointer place-items-center rounded-full border-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-fg',
                      color === option ? 'border-fg' : 'border-transparent',
                    )}
                  >
                    <input
                      type="radio"
                      name="stack-color"
                      value={option}
                      checked={color === option}
                      onChange={() => setColor(option)}
                      className="sr-only"
                    />
                    <span className="sr-only">{option}</span>
                    <span
                      aria-hidden="true"
                      className="size-7 rounded-full"
                      style={{ backgroundColor: stackColor(option) }}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          </Section>

          <Section title="What lands here on its own">
            <p className="text-sm text-fg-muted">
              New saves that match go to {draft.name}, unless an earlier rule
              sends them somewhere else.
            </p>
            <ul className="mt-3 space-y-1">
              {choices.map((when) => {
                const on = rules.some((entry) => sameWhen(entry, when))
                const label = ruleLabel(when)
                return (
                  <li key={label}>
                    <label className="flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-xl px-2 text-sm text-fg hover:bg-page">
                      {label}
                      <input
                        type="checkbox"
                        role="switch"
                        checked={on}
                        onChange={() =>
                          setRules((list) => toggle(list, when, sameWhen))
                        }
                        className="size-5 accent-[var(--lm-accent)]"
                      />
                    </label>
                  </li>
                )
              })}
            </ul>
            {tags.length > 0 && (
              <form
                className="mt-3 flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (
                    tag &&
                    !rules.some((when) => 'tag' in when && when.tag === tag)
                  )
                    setRules((list) => [...list, { tag }])
                }}
              >
                <label className="text-xs text-fg-muted">
                  Also take items tagged
                  <select
                    value={tag}
                    onChange={(event) => setTag(event.target.value)}
                    className="mt-1 block h-10 rounded-lg border border-line bg-page px-2 text-sm text-fg"
                  >
                    <option value="">Choose a tag</option>
                    {tags.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="submit"
                  disabled={!tag}
                  className="h-10 rounded-full bg-surface-2 px-4 text-sm font-semibold text-fg disabled:opacity-50"
                >
                  Add
                </button>
              </form>
            )}
          </Section>

          <Section title={`What ${draft.name} can do`}>
            <p className="text-sm text-fg-muted">
              Split councils warn you when a member needs something this AI is
              not set up for.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {STACK_CAPABILITIES.map((capability) => {
                const on = capabilities.includes(capability)
                return (
                  <button
                    key={capability}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setCapabilities((list) => toggle(list, capability))
                    }
                    className={cn(
                      'inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-accent-fg',
                      on
                        ? 'border-fg bg-fg text-page'
                        : 'border-line text-fg hover:bg-page',
                    )}
                  >
                    {on ? '✓ ' : ''}
                    {CAPABILITY_LABELS[capability].replace(/^./, (c) =>
                      c.toUpperCase(),
                    )}
                  </button>
                )
              })}
            </div>
          </Section>

          <div className="px-1">
            {confirming ? (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="text-fg">
                  Delete {stack.name}? Its items become Not in an AI yet, or
                  stay on their other stacks.
                </span>
                <button
                  type="button"
                  onClick={remove}
                  className="rounded-full bg-surface-2 px-4 py-2 font-semibold text-danger-text"
                >
                  Delete stack
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="font-medium text-fg underline underline-offset-4"
                >
                  Keep it
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="text-sm font-medium text-fg-muted underline underline-offset-4 hover:text-fg"
              >
                Delete stack (its items become Not in an AI yet)
              </button>
            )}
          </div>
        </div>

        <div className="space-y-6">
          <section
            aria-labelledby="stack-public-heading"
            className="rounded-3xl bg-surface p-5"
          >
            <h2
              id="stack-public-heading"
              className="text-base font-semibold text-fg"
            >
              Show on your profile
            </h2>
            <p className="mt-1 mb-3 text-sm text-fg-muted">
              {sharing.isPublic(stack.id)
                ? 'Anyone signed in can see this stack on your profile and copy it.'
                : 'Only you can see this stack.'}{' '}
              A stack can be public only when every item on it is public and its
              name passes the automatic review.
            </p>
            <StackShareSwitch
              stack={stack}
              items={state.items}
              sharing={sharing}
            />
          </section>
          <PinnedItems stacks={doc.stacks} stackId={stack.id} pins={pins} />
          <section aria-labelledby="stack-brief-heading">
            <div className="flex items-center justify-between gap-3">
              <h2
                id="stack-brief-heading"
                className="text-base font-semibold text-fg"
              >
                What {stack.name} reads
              </h2>
              <CopyButton text={brief} />
            </div>
            <pre className="st-code mt-3 overflow-x-auto p-4 whitespace-pre-wrap">
              <code>{brief}</code>
            </pre>
            <p className="mt-2 text-xs text-fg-muted">
              This is the saved version. Save changes to update it.
            </p>
          </section>
          <section
            aria-labelledby="stack-how-heading"
            className="rounded-3xl bg-surface p-5"
          >
            <h2
              id="stack-how-heading"
              className="text-base font-semibold text-fg"
            >
              How {stack.name} gets this
            </h2>
            <p className="mt-2 text-sm text-fg">
              {isDetectable(stack.app)
                ? `With the AgentLemon connector, ${stack.name} calls get_my_stack at the start of a task and reads this list. Ask it "what's on my stack?" to check.`
                : `If ${APP_LABELS[stack.app]} has the AgentLemon connector, it can call get_my_stack and name this stack. If not, paste the list into its project or custom instructions.`}
            </p>
            <div className="mt-3">
              <CopyButton
                text={projectText}
                label="Copy as project instructions"
              />
            </div>
          </section>
        </div>
      </div>
    </main>
  )
}

export default function StackSettingsPage() {
  const { route } = useRoute()
  return (
    <RequireAccount
      title="Stack settings"
      purpose="Sign in to change which items this AI covers."
      reason="Sign in to see your stack."
    >
      <SettingsScreen id={route.params.id ?? ''} />
    </RequireAccount>
  )
}
