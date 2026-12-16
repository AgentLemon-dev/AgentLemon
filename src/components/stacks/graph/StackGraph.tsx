import { Maximize2, Minus, Plus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/components/ui'
import { useTheme } from '@/theme/ThemeProvider'
import { GraphScene, parseColor, type SceneColors } from './scene'
import type { GraphData, GraphKind, GraphVariant } from './types'

const KIND_WORD: Record<GraphKind, string> = {
  skill: 'Skill',
  agent: 'Agent',
  council: 'Council',
}

function readColors(): SceneColors {
  const root = getComputedStyle(document.documentElement)
  const v = (name: string, fallback: string) =>
    root.getPropertyValue(name).trim() || fallback
  return {
    skill: parseColor(v('--lm-skill', 'rgb(250,214,40)')),
    agent: parseColor(v('--lm-agent', 'rgb(127,102,255)')),
    council: parseColor(v('--lm-council', 'rgb(34,197,94)')),
    text: [246, 241, 231],
    muted: [184, 176, 165],
    ground: [13, 12, 16],
    font: getComputedStyle(document.body).fontFamily || 'sans-serif',
    mono: v('--font-mono', 'ui-monospace, monospace'),
  }
}

const LOOK_LABEL: Record<GraphVariant, string> = {
  constellation: 'Constellation',
  nebula: 'Nebula',
  map: 'Map',
}

const HINT: Record<GraphVariant, string> = {
  constellation:
    'Drag anything · Scroll or pinch to zoom · Drop an item on a category to move it',
  nebula:
    'Drag to turn · Shift-drag to pan · Scroll to zoom · Drop an item on a category to move it',
  map: 'Drag cards · Scroll or pinch to zoom · Drop an item on a category to move it',
}

/**
 * The interactive Stacks picture. The canvas draws; this component owns the
 * controls around it (search, zoom, legend, the item panel). Every item stays
 * reachable without the canvas: search finds it and the panel edits it.
 */
export function StackGraph({
  variant,
  data,
  onMove,
  onOpen,
  className,
}: {
  variant: GraphVariant
  data: GraphData
  onMove: (key: string, category: string) => void
  onOpen?: (key: string) => void
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef<GraphScene | null>(null)
  const dataRef = useRef(data)
  dataRef.current = data
  const { theme } = useTheme()
  const [selected, setSelected] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [aiLinks, setAiLinks] = useState(true)
  const [spin, setSpin] = useState(true)
  const [toast, setToast] = useState('')
  const onMoveRef = useRef(onMove)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const scene = new GraphScene(
      canvas,
      variant,
      dataRef.current,
      readColors(),
      {
        select: setSelected,
        move: (key, category) => onMoveRef.current(key, category),
      },
    )
    sceneRef.current = scene
    Object.assign(canvas, { scene })
    return () => {
      scene.destroy()
      sceneRef.current = null
    }
    // A new theme rebuilds the scene with its colors.
  }, [variant, theme.id])

  useEffect(() => {
    sceneRef.current?.setData(data)
  }, [data])

  useEffect(() => {
    sceneRef.current?.setQuery(query)
  }, [query])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(''), 2600)
    return () => window.clearTimeout(id)
  }, [toast])

  const item = useMemo(
    () => data.items.find((entry) => entry.key === selected) ?? null,
    [data, selected],
  )
  const category = item
    ? data.categories.find((entry) => entry.id === item.category)
    : undefined
  const colors = useMemo(() => readColors(), [theme.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const rgb = (c: readonly number[]) => `rgb(${c.join(',')})`

  function move(key: string, to: string) {
    const name = data.items.find((entry) => entry.key === key)?.name
    const where = data.categories.find((entry) => entry.id === to)?.name
    onMove(key, to)
    setToast(`Moved ${name} to ${where}`)
  }

  useEffect(() => {
    onMoveRef.current = (key, to) => move(key, to)
  })

  const control =
    'grid size-10 place-items-center border border-[var(--st-line)] bg-[color-mix(in_srgb,var(--st-ground)_80%,transparent)] text-[var(--st-text)] backdrop-blur hover:bg-[var(--st-hover)] focus-visible:outline-2 focus-visible:outline-[var(--st-focus)]'

  return (
    <section
      aria-label={`${LOOK_LABEL[variant]} view of your items`}
      className={cn(
        'relative isolate overflow-hidden border border-[var(--st-line)] bg-[#0d0c10] text-[var(--st-text)]',
        className,
      )}
    >
      <canvas ref={canvasRef} className="absolute inset-0 block cursor-grab" />

      {/* Search */}
      <div className="absolute top-3 left-3 flex items-center gap-2">
        <label className="flex h-10 w-[min(16rem,calc(100vw-7rem))] items-center gap-2 border border-[var(--st-line)] bg-[color-mix(in_srgb,var(--st-ground)_80%,transparent)] px-3 backdrop-blur focus-within:border-[var(--st-focus)]">
          <Search
            className="size-4 text-[var(--st-muted)]"
            aria-hidden="true"
          />
          <span className="sr-only">Find an item</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find an item"
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--st-text)] outline-none placeholder:text-[var(--st-muted)]"
          />
        </label>
      </div>

      {/* Look options */}
      <div className="absolute top-3 right-3 flex items-center gap-2">
        {variant === 'constellation' && (
          <button
            type="button"
            aria-pressed={aiLinks}
            onClick={() => {
              setAiLinks(!aiLinks)
              sceneRef.current?.setOption('showAiLinks', !aiLinks)
            }}
            className="flex h-10 items-center gap-2 border border-[var(--st-line)] bg-[color-mix(in_srgb,var(--st-ground)_80%,transparent)] px-3 text-sm text-[var(--st-text)] backdrop-blur hover:bg-[var(--st-hover)] max-sm:hidden"
          >
            <span
              className={cn(
                'size-2.5',
                aiLinks ? 'bg-[var(--st-lemon)]' : 'bg-[var(--st-muted)]',
              )}
            />
            AI links
          </button>
        )}
        {variant === 'nebula' && (
          <button
            type="button"
            aria-pressed={spin}
            onClick={() => {
              setSpin(!spin)
              sceneRef.current?.setOption('autoRotate', !spin)
            }}
            className="flex h-10 items-center gap-2 border border-[var(--st-line)] bg-[color-mix(in_srgb,var(--st-ground)_80%,transparent)] px-3 text-sm text-[var(--st-text)] backdrop-blur hover:bg-[var(--st-hover)] max-sm:hidden"
          >
            <span
              className={cn(
                'size-2.5',
                spin ? 'bg-[var(--st-lemon)]' : 'bg-[var(--st-muted)]',
              )}
            />
            Slow spin
          </button>
        )}
      </div>

      {/* Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap max-sm:hidden items-center gap-x-4 gap-y-1 border border-[var(--st-line)] bg-[color-mix(in_srgb,var(--st-ground)_80%,transparent)] px-3 py-2 font-mono text-[11px] tracking-wider uppercase backdrop-blur">
        <span className="flex items-center gap-1.5">
          <i
            className="block size-2.5"
            style={{ background: rgb(colors.skill), borderRadius: '50%' }}
          />
          Skill
        </span>
        <span className="flex items-center gap-1.5">
          <i
            className="block size-2.5 rotate-45"
            style={{ background: rgb(colors.agent) }}
          />
          Agent
        </span>
        <span className="flex items-center gap-1.5">
          <i
            className="block size-3 [clip-path:polygon(25%_0,75%_0,100%_50%,75%_100%,25%_100%,0_50%)]"
            style={{ background: rgb(colors.council) }}
          />
          Council
        </span>
        {data.ais.map((ai) => (
          <span key={ai.id} className="flex items-center gap-1.5 max-sm:hidden">
            <i
              className="block size-2.5 border"
              style={{ borderColor: `rgb(${ai.color})` }}
            />
            {ai.name}
          </span>
        ))}
      </div>

      {/* Hint */}
      <p className="pointer-events-none absolute top-6 left-1/2 hidden -translate-x-1/2 text-xs whitespace-nowrap text-[var(--st-muted)] xl:block">
        {HINT[variant]}
      </p>

      <p className="pointer-events-none absolute top-16 left-3 text-xs text-[var(--st-muted)] sm:hidden">
        {variant === 'map'
          ? 'Drag to scroll · Pinch to zoom'
          : 'Tap a category to zoom in · Pinch to zoom'}
      </p>

      {/* Zoom */}
      <div
        className={cn(
          'absolute right-3 bottom-3 flex flex-col gap-1.5',
          item && 'sm:right-[22.5rem]',
        )}
      >
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => sceneRef.current?.zoomBy(1.35)}
          className={cn(control, 'max-sm:hidden')}
        >
          <Plus className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => sceneRef.current?.zoomBy(1 / 1.35)}
          className={cn(control, 'max-sm:hidden')}
        >
          <Minus className="size-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Fit everything"
          onClick={() => sceneRef.current?.fit()}
          className={control}
        >
          <Maximize2 className="size-4" aria-hidden="true" />
        </button>
      </div>

      {toast && (
        <p
          role="status"
          className="absolute top-16 left-1/2 -translate-x-1/2 border border-[var(--st-line)] bg-[var(--st-text)] px-3 py-2 text-sm font-semibold whitespace-nowrap text-[var(--st-tile-ink)]"
        >
          {toast}
        </p>
      )}

      {/* Item panel */}
      {item && (
        <aside
          aria-label={item.name}
          className="absolute inset-x-0 bottom-0 max-h-[60%] overflow-auto border-t border-[var(--st-line)] bg-[color-mix(in_srgb,#141218_94%,transparent)] p-5 backdrop-blur sm:inset-y-3 sm:right-3 sm:left-auto sm:max-h-none sm:w-[21rem] sm:border"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 font-mono text-[11px] tracking-wider text-[var(--st-muted)] uppercase">
                <i
                  className={cn(
                    'block size-2.5',
                    item.kind === 'agent' && 'rotate-45',
                  )}
                  style={{
                    background: rgb(colors[item.kind]),
                    borderRadius: item.kind === 'skill' ? '50%' : undefined,
                  }}
                />
                {KIND_WORD[item.kind]}
              </p>
              <h2 className="mt-1.5 text-xl font-semibold">{item.name}</h2>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={() => {
                setSelected(null)
                sceneRef.current?.select(null)
              }}
              className="grid size-9 place-items-center hover:bg-[var(--st-hover)]"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <label className="mt-5 block text-xs font-semibold text-[var(--st-muted)]">
            Category
            <select
              value={item.category}
              onChange={(event) => move(item.key, event.target.value)}
              className="mt-1.5 block h-10 w-full border border-[var(--st-line)] bg-[#0d0c10] px-2 text-sm text-[var(--st-text)]"
            >
              {data.categories.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="mt-5">
            <legend className="text-xs font-semibold text-[var(--st-muted)]">
              AIs that load this
            </legend>
            <div className="mt-2 space-y-1.5">
              {data.ais.map((ai) => (
                <label
                  key={ai.id}
                  className="flex items-center gap-3 border border-[var(--st-line)] px-3 py-2 text-sm"
                >
                  <input
                    type="checkbox"
                    readOnly
                    checked={item.ais.includes(ai.id)}
                    className="accent-[var(--st-lemon)]"
                  />
                  <i
                    className="block size-2.5"
                    style={{ background: `rgb(${ai.color})` }}
                  />
                  {ai.name}
                </label>
              ))}
            </div>
          </fieldset>
          <p className="mt-4 text-xs text-[var(--st-muted)]">
            In {category?.name ?? 'Unsorted'}. Drag it onto another category to
            move it.
          </p>
          {onOpen && (
            <button
              type="button"
              onClick={() => onOpen(item.key)}
              className="mt-4 h-10 w-full bg-[var(--st-text)] text-sm font-semibold text-[var(--st-tile-ink)]"
            >
              Open item
            </button>
          )}
        </aside>
      )}
    </section>
  )
}
