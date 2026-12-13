import '@/theme/stacks.css'
import { Map as MapIcon, Pin, Plus, Route, SquareKanban } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PageHold } from '@/components/PageShell'
import RequireAccount from '@/components/RequireAccount'
import { NewStackDialog } from '@/components/stacks/NewStackDialog'
import type { LiveStatus } from '@/components/stacks/live'
import {
  LiveChip,
  LiveRegion,
  MoveMenu,
  type MoveTarget,
} from '@/components/stacks/parts'
import { usePublicStacks } from '@/components/stacks/usePublicStacks'
import { PinnedItems, usePinsDoc } from '@/components/stacks/PinnedItems'
import { PhoneStacks } from '@/components/stacks/PhoneStacks'
import { RulesDialog } from '@/components/stacks/RulesDialog'
import { SplitEditor } from '@/components/stacks/SplitEditor'
import { StackBoard, type BoardActions } from '@/components/stacks/StackBoard'
import { StackMap, type MapActions } from '@/components/stacks/StackMap'
import { WorkCategories } from '@/components/stacks/WorkCategories'
import {
  isCouncil,
  useMediaQuery,
  useNow,
  usePageVisible,
  useStacks,
  type StacksState,
} from '@/components/stacks/useStacks'
import {
  ArrowIcon,
  cn,
  primaryButtonClass,
  secondaryButtonClass,
} from '@/components/ui'
import { MAX_STACKS } from '@/lib/stacks'
import { Link } from '@/router/Router'
import { browserStorage, clearMapCache, saveMapCache } from '@/theme/appearance'
import { useForcedDark, useTheme } from '@/theme/ThemeProvider'
import type { StacksDoc } from '@/types/stack'

type View = 'map' | 'board' | 'categories'

function readView(): View {
  const value = new URLSearchParams(window.location.search).get('view')
  // `categories` is an opt-in trial (README section 4, 2026-12-13); links to
  // the map and the board keep working as before.
  return value === 'board' || value === 'categories' ? value : 'map'
}

function writeView(view: View) {
  const url = new URL(window.location.href)
  if (view === 'map') url.searchParams.delete('view')
  else url.searchParams.set('view', view)
  // Not a navigation: the page and its focus stay where they are.
  window.history.replaceState(window.history.state, '', url)
}

function ViewToggle({
  view,
  setView,
  tone,
}: {
  view: View
  setView: (view: View) => void
  tone: 'site' | 'map'
}) {
  const options: { value: View; label: string; icon: typeof MapIcon }[] = [
    { value: 'map', label: 'Map', icon: MapIcon },
    { value: 'board', label: 'Board', icon: SquareKanban },
  ]
  return (
    <div
      role="group"
      aria-label="View"
      className={cn(
        'inline-flex rounded-full p-1',
        tone === 'map' ? 'border border-[var(--st-line)]' : 'bg-surface',
      )}
    >
      {options.map(({ value, label, icon: Icon }) => {
        const on = view === value
        return (
          <button
            key={value}
            type="button"
            aria-pressed={on}
            onClick={() => setView(value)}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2',
              tone === 'map'
                ? on
                  ? 'bg-[var(--st-text)] text-[var(--st-ground)] focus-visible:outline-[var(--st-lemon)]'
                  : 'text-[var(--st-muted)] hover:text-[var(--st-text)] focus-visible:outline-[var(--st-lemon)]'
                : on
                  ? 'bg-fg text-page focus-visible:outline-accent-fg'
                  : 'text-fg-muted hover:text-fg focus-visible:outline-accent-fg',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </button>
        )
      })}
    </div>
  )
}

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
          of your items each AI loads, to draw the map. You can clear it in
          Settings.
        </p>
      </div>
    </main>
  )
}

function SiteHeader({
  view,
  setView,
  wide,
  doc,
  live,
  onRules,
  onNew,
}: {
  view: View
  setView: (view: View) => void
  wide: boolean
  doc: StacksDoc
  live: LiveStatus
  onRules: () => void
  onNew: () => void
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="eyebrow">Your AIs</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1
            tabIndex={-1}
            className="text-4xl font-semibold tracking-[-0.02em] text-fg outline-none"
          >
            Stacks
          </h1>
          <LiveChip status={live} tone="site" />
        </div>
        <p className="mt-2 max-w-xl text-fg-muted">
          Which AI covers each of your skills, agents and councils.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {wide && <ViewToggle view={view} setView={setView} tone="site" />}
        <button
          type="button"
          onClick={onRules}
          className={secondaryButtonClass}
        >
          <Route className="size-4" aria-hidden="true" />
          Routing rules
        </button>
        <button
          type="button"
          onClick={onNew}
          disabled={doc.stacks.length >= MAX_STACKS}
          className={primaryButtonClass}
        >
          <Plus className="size-4" aria-hidden="true" />
          New stack
        </button>
      </div>
    </header>
  )
}

function MapHeader({
  view,
  setView,
  live,
  onRules,
  onNew,
  full,
  pinned,
}: {
  view: View
  setView: (view: View) => void
  live: LiveStatus
  onRules: () => void
  onNew: () => void
  full: boolean
  pinned: number
}): ReactNode {
  return (
    <div className="st-glass flex flex-[1_1_auto] flex-col items-start gap-3 p-4">
      <div>
        <p className="st-muted font-mono text-[10px] tracking-[0.14em]">
          YOUR AIS
        </p>
        <div className="mt-1 flex items-center gap-3">
          <h1
            tabIndex={-1}
            className="text-3xl font-semibold tracking-[-0.02em] outline-none"
          >
            Stacks
          </h1>
          <LiveChip status={live} tone="map" />
        </div>
      </div>
      <ViewToggle view={view} setView={setView} tone="map" />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onNew}
          disabled={full}
          title={
            full
              ? `You have ${MAX_STACKS} stacks, the most there can be.`
              : undefined
          }
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--st-lemon)] px-3.5 text-sm font-semibold text-[var(--st-tile-ink)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--st-lemon)]"
        >
          <Plus className="size-4" aria-hidden="true" />
          New stack
        </button>
        <button
          type="button"
          onClick={onRules}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--st-line)] px-3.5 text-sm font-semibold text-[var(--st-text)] transition hover:bg-[var(--st-line)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--st-lemon)]"
        >
          <Route className="size-4" aria-hidden="true" />
          Routing rules
        </button>
        {pinned > 0 && (
          <button
            type="button"
            onClick={() => {
              setView('board')
              window.setTimeout(
                () => document.getElementById('pinned')?.scrollIntoView(),
                50,
              )
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--st-line)] px-3.5 text-sm font-semibold text-[var(--st-text)] transition hover:bg-[var(--st-line)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--st-lemon)]"
          >
            <Pin className="size-4" aria-hidden="true" />
            Pinned from others ({pinned})
          </button>
        )}
      </div>
    </div>
  )
}

function StacksScreen() {
  const { user } = useAuth()
  const state = useStacks()
  const pins = usePinsDoc()
  const sharing = usePublicStacks(state.doc, pins.doc, { keepCurrent: true })
  const now = useNow()
  const visible = usePageVisible()
  const wide = useMediaQuery('(min-width: 768px)')
  const [phoneMap, setPhoneMap] = useState(false)
  const [view, setViewState] = useState<View>(readView)
  const [highlight, setHighlight] = useState<string | null>(null)
  const [moveTarget, setMoveTarget] = useState<MoveTarget | null>(null)
  const [split, setSplit] = useState<{
    id: string
    preset?: Record<string, string>
  } | null>(null)
  const [creating, setCreating] = useState(false)
  const [editingRules, setEditingRules] = useState(false)
  const [scrollTo, setScrollTo] = useState<string | null>(null)

  const setView = (next: View) => {
    if (!wide) {
      setPhoneMap(next === 'map')
      return
    }
    setViewState(next)
    writeView(next)
  }

  // The map is always dark, so while it is on screen the whole page is too
  // (nav and footer included). Loading counts as the map when the map is
  // what will show, so a returning user never sees a cream frame first.
  const categoriesWanted = view === 'categories'
  const mapWanted = !categoriesWanted && (wide ? view === 'map' : phoneMap)
  const mapShown =
    mapWanted &&
    (state.status === 'loading' || (state.status === 'ready' && !!state.doc))
  useMapTheme(mapShown, mapWanted && !mapShown)

  useEffect(() => {
    if (!scrollTo) return
    const element = document.getElementById(scrollTo)
    element?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setScrollTo(null)
  }, [scrollTo, view])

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
            className={cn(secondaryButtonClass, 'mt-5')}
          >
            Try again
          </button>
        </div>
      </main>
    )
  if (!state.doc) return <Setup state={state} />

  const doc = state.doc
  if (categoriesWanted)
    return (
      <WorkCategories
        uid={user?.uid ?? null}
        doc={doc}
        items={state.items}
        onBack={() => {
          setViewState('map')
          writeView('map')
        }}
      />
    )
  const councils = state.items.filter(isCouncil)
  const splitCouncil = split
    ? councils.find((council) => council.id === split.id)
    : undefined

  const move = (
    key: MoveTarget['key'],
    from: string | null,
    to: string,
    copy: boolean,
  ) => void state.move(key, from, to, copy)

  const boardActions: BoardActions = {
    openMove: setMoveTarget,
    move,
    remove: (key, from) => void state.remove(key, from),
    openSplit: (id) => setSplit({ id }),
    newStack: () => setCreating(true),
    rules: () => setEditingRules(true),
  }

  const mapActions: MapActions = {
    openMove: setMoveTarget,
    move,
    openSplit: (id, preset) => setSplit({ id, preset }),
    newStack: () => setCreating(true),
    rules: () => setEditingRules(true),
    showBoard: (focus) => {
      setView('board')
      if (focus === 'unsorted') setScrollTo('stacks-unsorted')
      else if (focus) {
        setHighlight(focus)
        setScrollTo(`stack-column-${focus}`)
      }
    },
  }

  const showMap = mapWanted

  return (
    <>
      <LiveRegion text={state.announcement} />
      {showMap ? (
        <main className="relative w-full flex-1">
          {state.problem && (
            <div className="absolute inset-x-4 top-4 z-30 mx-auto max-w-xl">
              <Problem text={state.problem} onDismiss={state.clearProblem} />
            </div>
          )}
          <StackMap
            doc={doc}
            items={state.items}
            events={state.activity?.events ?? []}
            now={now}
            paused={!visible}
            live={state.live}
            lastMove={state.lastMove}
            actions={mapActions}
            header={
              !wide ? (
                <ViewToggle view="map" setView={setView} tone="map" />
              ) : (
                <MapHeader
                  view={view}
                  setView={setView}
                  live={state.live}
                  onRules={() => setEditingRules(true)}
                  onNew={() => setCreating(true)}
                  full={doc.stacks.length >= MAX_STACKS}
                  pinned={Object.keys(pins.doc?.pins ?? {}).length}
                />
              )
            }
          />
        </main>
      ) : (
        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 pt-10 pb-24 sm:px-6 sm:pt-14">
          <SiteHeader
            view={view}
            setView={setView}
            wide={wide}
            doc={doc}
            live={state.live}
            onRules={() => setEditingRules(true)}
            onNew={() => setCreating(true)}
          />
          {state.problem && (
            <Problem text={state.problem} onDismiss={state.clearProblem} />
          )}
          {!wide && <ViewToggle view="board" setView={setView} tone="site" />}
          {wide ? (
            <StackBoard
              doc={doc}
              items={state.items}
              now={now}
              moves={state.recentMoves}
              actions={boardActions}
              highlight={highlight}
              sharing={sharing}
            />
          ) : (
            <PhoneStacks
              doc={doc}
              items={state.items}
              now={now}
              move={state.move}
              remove={state.remove}
              openSplit={(id) => setSplit({ id })}
              sharing={sharing}
            />
          )}
          <PinnedItems stacks={doc.stacks} pins={pins} />
        </main>
      )}

      {moveTarget && (
        <MoveMenu
          doc={doc}
          target={moveTarget}
          onClose={() => setMoveTarget(null)}
          onMove={(to, copy) => {
            setMoveTarget(null)
            move(moveTarget.key, moveTarget.from, to, copy)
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
          preset={split?.preset}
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

/**
 * Hold the dark override while the map shows, and remember (outside the
 * saved theme) that /stacks opens on the map, for the pre-paint script.
 */
function useMapTheme(shown: boolean, settledWithoutMap: boolean) {
  const { appearance } = useTheme()
  useForcedDark(shown, { takeOver: true })
  useEffect(() => {
    if (shown) saveMapCache(browserStorage(), appearance)
    else if (settledWithoutMap) clearMapCache(browserStorage())
  }, [shown, settledWithoutMap, appearance])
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
