import '@/theme/stacks.css'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PageHold } from '@/components/PageShell'
import RequireAccount from '@/components/RequireAccount'
import { NewStackDialog } from '@/components/stacks/NewStackDialog'
import { LiveRegion } from '@/components/stacks/parts'
import { usePublicStacks } from '@/components/stacks/usePublicStacks'
import { usePinsDoc } from '@/components/stacks/PinnedItems'
import { RulesDialog } from '@/components/stacks/RulesDialog'
import { SplitEditor } from '@/components/stacks/SplitEditor'
import { WorkCategories } from '@/components/stacks/WorkCategories'
import {
  isCouncil,
  useMediaQuery,
  useNow,
  useStacks,
  type StacksState,
} from '@/components/stacks/useStacks'
import {
  ArrowIcon,
  cn,
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/ui'
import { copyItem } from '@/lib/stacks'
import type { AgentManifest } from '@/types/agent'
import type { SkillManifest } from '@/types/skill'
import type { ItemKey } from '@/types/stack'
import { loadCatalog } from '@/lib/publicCatalog'
import { resolveStarter, type StarterRow } from '@/lib/starterStack'
import { Link } from '@/router/Router'

function Problem({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-sm text-danger-text"
    >
      <span>{text}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="shrink-0 font-semibold text-fg underline underline-offset-4"
      >
        Dismiss
      </button>
    </div>
  )
}

type StarterAi = 'claude' | 'chatgpt' | 'both'

/**
 * For a brand-new account with nothing saved: pick the AI you use and three
 * popular public items, and add them in one press. Each becomes your own
 * private copy (Make my version), placed in the AI you picked.
 */
function StarterPicker({
  state,
  rows,
}: {
  state: StacksState
  rows: readonly StarterRow[]
}) {
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(rows.map((row) => `${row.kind}:${row.id}`)),
  )
  const [ai, setAi] = useState<StarterAi>('claude')
  const { user } = useAuth()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState('')

  async function add() {
    setBusy(true)
    setFailed('')
    const chosen = rows.filter((row) => picked.has(`${row.kind}:${row.id}`))
    const doc = await state.setup()
    if (doc && chosen.length > 0 && user) {
      const ids = doc.stacks
        .filter((stack) => ai === 'both' || stack.app === ai)
        .map((stack) => stack.id)
      try {
        const { loadPublicManifest, copyId, withProfile } =
          await import('@/components/detail/ItemSaveActions')
        const made: ItemKey[] = []
        for (const row of chosen) {
          const manifest = await loadPublicManifest(row.kind, row.id)
          const newId = copyId(manifest.id)
          await withProfile(user, async () => {
            if (row.kind === 'agent') {
              const { createAgent } = await import('@/services/agents')
              await createAgent({
                ...(manifest as AgentManifest),
                id: newId,
                visibility: 'private',
              })
            } else {
              const { createSkill } = await import('@/services/skills')
              await createSkill({
                ...(manifest as SkillManifest),
                id: newId,
                visibility: 'private',
              })
            }
          })
          made.push(`${row.kind}:${newId}` as ItemKey)
        }
        const { stackStore } = await import('@/services/stackStore')
        await (
          await stackStore()
        ).change((current) =>
          made.reduce(
            (acc, key) =>
              ids.reduce(
                (inner, id) => copyItem(inner, key, id, new Date()),
                acc,
              ),
            current,
          ),
        )
        await state.reload()
      } catch (caught) {
        const reason = caught instanceof Error ? caught.message : ''
        setFailed(
          `Your stacks are ready, but the starter items could not be added. ${reason}`.trim(),
        )
        await state.reload()
      }
    }
    setBusy(false)
  }

  const choices: { id: StarterAi; label: string }[] = [
    { id: 'claude', label: 'Claude' },
    { id: 'chatgpt', label: 'ChatGPT' },
    { id: 'both', label: 'Both' },
  ]
  return (
    <div className="mt-6 space-y-5">
      <fieldset>
        <legend className="eyebrow">Which AI do you use?</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {choices.map((choice) => (
            <label
              key={choice.id}
              className={cn(
                'inline-flex min-h-11 cursor-pointer items-center border px-4 font-semibold',
                ai === choice.id
                  ? 'border-fg bg-fg text-page'
                  : 'border-border text-fg hover:border-fg',
              )}
            >
              <input
                type="radio"
                name="starter-ai"
                checked={ai === choice.id}
                onChange={() => setAi(choice.id)}
                className="sr-only"
              />
              {choice.label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="eyebrow">Your starter stack</legend>
        <ul className="mt-2 space-y-2">
          {rows.map((row) => {
            const key = `${row.kind}:${row.id}`
            return (
              <li key={key}>
                <label className="flex cursor-pointer items-start gap-3 border border-border p-3 hover:border-fg">
                  <input
                    type="checkbox"
                    checked={picked.has(key)}
                    onChange={() =>
                      setPicked((current) => {
                        const next = new Set(current)
                        if (next.has(key)) next.delete(key)
                        else next.add(key)
                        return next
                      })
                    }
                    className="mt-1 size-5 shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="font-semibold text-fg">{row.name}</span>{' '}
                    <span className="border border-border px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-fg-muted uppercase">
                      {row.kind}
                    </span>
                    <span className="block text-sm text-fg-muted">
                      {row.blurb}
                    </span>
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      </fieldset>
      {failed && (
        <p role="alert" className="text-sm text-danger-text">
          {failed}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy || picked.size === 0}
          onClick={() => void add()}
          className={primaryButtonClass}
        >
          {busy
            ? 'Adding…'
            : `Add these to ${ai === 'claude' ? 'Claude' : ai === 'chatgpt' ? 'ChatGPT' : 'both'}`}
          <ArrowIcon />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            await state.setup()
            setBusy(false)
          }}
          className={secondaryButtonClass}
        >
          Start empty
        </button>
      </div>
    </div>
  )
}

function Setup({ state }: { state: StacksState }) {
  const [busy, setBusy] = useState(false)
  const { items } = state
  const fromClaude = items.filter((item) => item.origin_app === 'claude').length
  const fromChatGPT = items.filter(
    (item) => item.origin_app === 'chatgpt',
  ).length
  const rest = items.length - fromClaude - fromChatGPT
  const [starter, setStarter] = useState<StarterRow[]>([])
  useEffect(() => {
    if (items.length > 0) return
    let active = true
    loadCatalog()
      .then((catalog) => {
        if (active) setStarter(resolveStarter(catalog))
      })
      .catch(() => {
        // Without the catalog the page offers the plain setup.
      })
    return () => {
      active = false
    }
  }, [items.length])
  const showStarter = items.length === 0 && starter.length > 0
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
      <div className="glass rounded-3xl p-6 sm:p-10">
        <p className="eyebrow">Your AIs</p>
        <h1
          tabIndex={-1}
          className="mt-2 text-4xl font-semibold tracking-[-0.02em] text-fg outline-none"
        >
          {showStarter
            ? `Start with ${starter.length} popular ${starter.length === 1 ? 'item' : 'items'}.`
            : 'Set up stacks from what you have.'}
        </h1>
        <p className="mt-3 text-fg">
          {showStarter
            ? 'A stack is the set of skills and agents one AI uses, like Claude or ChatGPT. Pick your AI and we add the items below. Keep them or remove them any time.'
            : 'A stack is one AI you use, like Claude or ChatGPT, and the skills, agents and councils it covers. Each AI then knows what is its job and what to hand to another AI.'}
        </p>
        {showStarter ? (
          <StarterPicker state={state} rows={starter} />
        ) : items.length === 0 ? (
          <p className="mt-5 text-sm text-fg">
            You have no skills, agents or councils yet. Set up now and every
            item you save from Claude or ChatGPT lands in its stack by itself.
            Anything else waits in Not in an AI yet until you move it.
          </p>
        ) : (
          <ul className="mt-5 space-y-1.5 text-sm text-fg">
            {fromClaude > 0 && (
              <li>
                A Claude stack gets the {fromClaude}{' '}
                {fromClaude === 1 ? 'item' : 'items'} you saved from Claude.
              </li>
            )}
            {fromChatGPT > 0 && (
              <li>
                A ChatGPT stack gets the {fromChatGPT}{' '}
                {fromChatGPT === 1 ? 'item' : 'items'} you saved from ChatGPT.
              </li>
            )}
            {(fromClaude === 0 || fromChatGPT === 0) && (
              <li>
                {fromClaude === 0 && fromChatGPT === 0
                  ? 'Claude and ChatGPT stacks start empty'
                  : fromClaude === 0
                    ? 'A Claude stack starts empty'
                    : 'A ChatGPT stack starts empty'}
                , and fill as you save from them.
              </li>
            )}
            {rest > 0 && (
              <li>
                The other {rest} {rest === 1 ? 'item waits' : 'items wait'} in
                Not in an AI yet, for you to place.
              </li>
            )}
          </ul>
        )}
        {state.problem && (
          <div className="mt-5">
            <Problem text={state.problem} onDismiss={state.clearProblem} />
          </div>
        )}
        {!showStarter && (
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                await state.setup()
                setBusy(false)
              }}
              className={primaryButtonClass}
            >
              {busy ? 'Setting up…' : 'Set up stacks'}
              <ArrowIcon />
            </button>
            {items.length === 0 && (
              <Link
                to="/settings#settings-connector"
                className={secondaryButtonClass}
              >
                Connect your AI
              </Link>
            )}
          </div>
        )}
        <p className="mt-4 text-xs text-fg-muted">
          Your stacks are private. AgentLemon also keeps a private log of which
          of your items each AI loads. You can clear it in Settings.
        </p>
      </div>
    </main>
  )
}

function StacksScreen() {
  const { user } = useAuth()
  const state = useStacks()
  const pins = usePinsDoc()
  const sharing = usePublicStacks(state.doc, pins.doc, { keepCurrent: true })
  const now = useNow()
  const wide = useMediaQuery('(min-width: 768px)')
  const [split, setSplit] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [editingRules, setEditingRules] = useState(false)

  if (state.status === 'loading') return <PageHold />
  if (state.status === 'error')
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <div className="glass rounded-3xl p-6 sm:p-8">
          <h1
            tabIndex={-1}
            className="text-4xl font-semibold tracking-[-0.02em] text-fg outline-none"
          >
            Stacks
          </h1>
          <p role="alert" className="mt-3 text-sm text-danger-text">
            {state.error}
          </p>
          <button
            type="button"
            onClick={() => void state.reload()}
            className={secondaryButtonClass}
          >
            Try again
          </button>
        </div>
      </main>
    )
  if (!state.doc) return <Setup state={state} />

  const doc = state.doc
  const splitCouncil = split
    ? state.items.filter(isCouncil).find((council) => council.id === split)
    : undefined

  return (
    <>
      <LiveRegion text={state.announcement} />
      {state.problem && (
        <div className="mx-auto mt-6 w-full max-w-7xl px-4 sm:px-6">
          <Problem text={state.problem} onDismiss={state.clearProblem} />
        </div>
      )}
      <WorkCategories
        uid={user?.uid ?? null}
        doc={doc}
        items={state.items}
        actions={{
          setCovered: (key, stackId, on) => {
            const placed = doc.placements[key]?.stacks ?? []
            if (!on) void state.remove(key, stackId)
            else if (placed.length === 0)
              void state.move(key, null, stackId, false)
            else void state.move(key, placed[0], stackId, true)
          },
          openSplit: setSplit,
          newStack: () => setCreating(true),
          rules: () => setEditingRules(true),
          sharing,
          pins,
        }}
      />
      {splitCouncil && (
        <SplitEditor
          doc={doc}
          council={splitCouncil}
          items={state.items}
          wide={wide}
          now={now}
          onSave={(members) => state.saveSplit(splitCouncil.id, members)}
          onClose={() => setSplit(null)}
        />
      )}
      {creating && (
        <NewStackDialog
          doc={doc}
          items={state.items}
          onCreate={async (input, start) =>
            (await state.addStack(input, start)) !== null
          }
          onClose={() => setCreating(false)}
        />
      )}
      {editingRules && (
        <RulesDialog
          doc={doc}
          items={state.items}
          apply={(change, done) => state.apply(change, [], done)}
          onClose={() => setEditingRules(false)}
        />
      )}
    </>
  )
}

export default function StacksPage() {
  return (
    <RequireAccount
      title="Stacks"
      purpose="Sign in to choose which AI covers each of your skills, agents and councils."
      reason="Sign in to set up your stacks."
    >
      <StacksScreen />
    </RequireAccount>
  )
}
