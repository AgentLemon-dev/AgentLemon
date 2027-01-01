import '@/theme/stacks.css'
import { useMemo, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PageHold } from '@/components/PageShell'
import RequireAccount from '@/components/RequireAccount'
import { NewStackDialog } from '@/components/stacks/NewStackDialog'
import { LiveRegion } from '@/components/stacks/parts'
import { usePinsDoc } from '@/components/stacks/PinnedItems'
import { RulesDialog } from '@/components/stacks/RulesDialog'
import { SplitEditor } from '@/components/stacks/SplitEditor'
import { WorkCategories } from '@/components/stacks/WorkCategories'
import {
  isCouncil,
  type LoadedItem,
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
import type { PinKey } from '@/lib/stackPins'
import type { StackApp, StacksDoc } from '@/types/stack'
import { APP_LABELS, STACK_APPS } from '@/lib/stacks'
import {
  CategoryError,
  addCategory,
  MAX_CATEGORY_NAME,
  normalizeCategoryName,
  workStacks,
} from '@/lib/workCategories'
import { workCategoryStore } from '@/services/stackStore'
import { categoryProblemText } from '@/components/stacks/useWorkCategories'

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
  const [apps, setApps] = useState<StackApp[]>(['claude'])
  const [name, setName] = useState('Personal projects')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  async function setup() {
    setBusy(true)
    setProblem('')
    try {
      const store = await workCategoryStore()
      await store.change((doc) => {
        const existing = workStacks(doc).some(
          (stack) =>
            stack.name.toLowerCase() ===
            normalizeCategoryName(name).toLowerCase(),
        )
        return existing ? doc : addCategory(doc, name, new Date())
      })
      await state.setup(apps)
    } catch (error) {
      setProblem(
        error instanceof CategoryError
          ? categoryProblemText(error.reason)
          : 'Could not create your first stack.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
      <form
        className="glass space-y-5 rounded-3xl p-6 sm:p-10"
        onSubmit={(event) => {
          event.preventDefault()
          void setup()
        }}
      >
        <div>
          <h1
            tabIndex={-1}
            className="text-4xl font-semibold tracking-[-0.02em] text-fg outline-none"
          >
            Create your first stack
          </h1>
          <p className="mt-3 text-fg">
            A stack brings together the skills, agents and councils you use for
            one part of your life.
          </p>
        </div>
        <fieldset>
          <legend className="text-sm font-semibold text-fg">
            Which AIs do you use?
          </legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {STACK_APPS.map((app) => (
              <label
                key={app}
                className={cn(
                  'inline-flex min-h-11 cursor-pointer items-center rounded-full px-4 text-sm font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-fg',
                  apps.includes(app)
                    ? 'bg-fg text-page'
                    : 'bg-surface-2 text-fg',
                )}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={apps.includes(app)}
                  onChange={(event) =>
                    setApps((current) =>
                      event.target.checked
                        ? [...current, app]
                        : current.filter((choice) => choice !== app),
                    )
                  }
                />
                {APP_LABELS[app]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm font-semibold text-fg">
          First stack name
          <input
            value={name}
            required
            maxLength={MAX_CATEGORY_NAME}
            onChange={(event) => setName(event.target.value)}
            className="mt-2 block min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-fg focus-visible:outline-2 focus-visible:outline-accent-fg"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          {['Personal projects', 'Classes', 'Job search'].map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              aria-pressed={name === suggestion}
              className={secondaryButtonClass}
              onClick={() => setName(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
        {(problem || state.problem) && (
          <p role="alert" className="text-sm text-danger-text">
            {problem || state.problem}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !name.trim()}
          className={primaryButtonClass}
        >
          {busy ? 'Setting up…' : 'Create stack'} <ArrowIcon />
        </button>
      </form>
    </main>
  )
}

function StacksScreen() {
  const { user } = useAuth()
  const state = useStacks()
  const pins = usePinsDoc()
  const now = useNow()
  const wide = useMediaQuery('(min-width: 768px)')
  const [split, setSplit] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [editingRules, setEditingRules] = useState(false)

  // Bookmarks the AIs use show as cards beside the user's own items. They are
  // read from the private bookmark list (no new stored field), and their
  // category lives in the existing category document.
  const bookmarks = useMemo<LoadedItem[]>(
    () =>
      Object.entries(pins.doc?.pins ?? {}).map(([key, pin]) => {
        const [kind, ...rest] = key.split(':')
        return {
          kind: kind as 'agent' | 'skill',
          id: rest.join(':'),
          version: pin.version,
          name: pin.name,
          text: '',
          tags: [],
          bookmark: { author: pin.author, version: pin.version },
        }
      }),
    [pins.doc],
  )
  const viewDoc = useMemo<StacksDoc | null>(
    () =>
      state.doc && {
        ...state.doc,
        placements: {
          ...state.doc.placements,
          ...Object.fromEntries(
            Object.entries(pins.doc?.pins ?? {}).map(([key, pin]) => [
              key,
              {
                stacks: pin.stacks,
                placed_by: 'user' as const,
                updated_at: pin.pinned_at,
              },
            ]),
          ),
        },
      },
    [state.doc, pins.doc],
  )
  const shown = useMemo(
    () => [...state.items, ...bookmarks],
    [state.items, bookmarks],
  )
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
  if (!state.doc || !viewDoc) return <Setup state={state} />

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
        uid={user!.uid}
        refreshItems={state.refreshItems}
        doc={viewDoc}
        items={shown}
        actions={{
          setCovered: (key, stackId, on) => {
            if (pins.doc?.pins[key as PinKey]) {
              if (on) void pins.addTo(key as PinKey, stackId)
              else void pins.remove(key as PinKey, stackId, true)
              return
            }
            const placed = doc.placements[key]?.stacks ?? []
            if (!on) void state.remove(key, stackId)
            else if (placed.length === 0)
              void state.move(key, null, stackId, false)
            else void state.move(key, placed[0], stackId, true)
          },
          openSplit: setSplit,
          addAi: () => setCreating(true),
          rules: () => setEditingRules(true),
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
      purpose="Sign in to group skills, agents and councils into stacks for different parts of your life."
      reason="Sign in to set up your stacks."
    >
      <StacksScreen />
    </RequireAccount>
  )
}
