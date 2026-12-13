import '@/theme/stacks.css'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PageHold } from '@/components/PageShell'
import RequireAccount from '@/components/RequireAccount'
import { NewStackDialog } from '@/components/stacks/NewStackDialog'
import {
  LiveRegion,
  MoveMenu,
  type MoveTarget,
} from '@/components/stacks/parts'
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
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/ui'
import { Link } from '@/router/Router'
import { browserStorage, clearMapCache } from '@/theme/appearance'
import { useForcedDark } from '@/theme/ThemeProvider'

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

function Setup({ state }: { state: StacksState }) {
  const [busy, setBusy] = useState(false)
  const { items } = state
  const fromClaude = items.filter((item) => item.origin_app === 'claude').length
  const fromChatGPT = items.filter(
    (item) => item.origin_app === 'chatgpt',
  ).length
  const rest = items.length - fromClaude - fromChatGPT
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
      <div className="glass rounded-3xl p-6 sm:p-10">
        <p className="eyebrow">Your AIs</p>
        <h1
          tabIndex={-1}
          className="mt-2 text-4xl font-semibold tracking-[-0.02em] text-fg outline-none"
        >
          Set up stacks from what you have.
        </h1>
        <p className="mt-3 text-fg">
          A stack is one AI you use, like Claude or ChatGPT, and the skills,
          agents and councils it covers. Each AI then knows what is its job and
          what to hand to another AI.
        </p>
        {items.length === 0 ? (
          <p className="mt-5 text-sm text-fg">
            You have no skills, agents or councils yet. Set up now and every
            item you save from Claude or ChatGPT lands in its stack by itself.
            Anything else waits on the bench for you to place.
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
                The other {rest} {rest === 1 ? 'item waits' : 'items wait'} on
                the bench, for you to place.
              </li>
            )}
          </ul>
        )}
        {state.problem && (
          <div className="mt-5">
            <Problem text={state.problem} onDismiss={state.clearProblem} />
          </div>
        )}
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
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null)
  const [split, setSplit] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [editingRules, setEditingRules] = useState(false)

  // /stacks used to open on a dark map and remember that for the pre-paint
  // script. It no longer does, so forget it once.
  useEffect(() => clearMapCache(browserStorage()), [])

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
          openMove: setMoveTarget,
          openSplit: setSplit,
          newStack: () => setCreating(true),
          rules: () => setEditingRules(true),
          sharing,
          pins,
        }}
      />
      {moveTarget && (
        <MoveMenu
          doc={doc}
          target={moveTarget}
          onClose={() => setMoveTarget(null)}
          onMove={(to, copy) => {
            setMoveTarget(null)
            void state.move(moveTarget.key, moveTarget.from, to, copy)
          }}
          onRemove={
            moveTarget.from
              ? () => {
                  setMoveTarget(null)
                  void state.remove(moveTarget.key, moveTarget.from!)
                }
              : null
          }
        />
      )}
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
  // While a remembered session restores, keep whatever the pre-paint script
  // painted; signed out, the saved theme comes back at once.
  const { status } = useAuth()
  const [prePainted] = useState(
    () => document.documentElement.dataset.paint === 'map',
  )
  useForcedDark(prePainted && status === 'restoring', { takeOver: true })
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
