import { Maximize2, Minus, Plus, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/components/ui'
import { useTheme } from '@/theme/ThemeProvider'
import { GraphScene, parseColor, type SceneColors } from './scene'
import type { GraphData, GraphKind, GraphVariant } from './types'

const KIND_WORD: Record<GraphKind, string> = {
  skill: 'skill',
  agent: 'agent',
  council: 'council',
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
  map: 'Map',
}

const HINT: Record<GraphVariant, string> = {
  constellation:
    'Drag anything · Scroll or pinch to zoom · Drop an item on a category to move it',
  map: 'Drag cards · Scroll or pinch to zoom · Drop an item on a category to move it',
}

/**
 * The interactive Stacks picture (README section 4, 2026-12-16). The canvas
 * draws and is hidden from screen readers; every category and item also has
 * a real button in a visually hidden list, so the keyboard reaches all of
 * them. Focusing a button rings its node and brings it into view.
 */
export function StackGraph({
  variant,
  data,
  openKey,
  onMove,
  onOpen,
  className,
}: {
  variant: GraphVariant
  data: GraphData
  /** The item whose pop-up is open, ringed on the canvas. */
  openKey: string | null
  onMove: (key: string, category: string) => void
  onOpen: (key: string) => void
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sceneRef = useRef<GraphScene | null>(null)
  const latest = useRef({ data, onMove, onOpen })
  const { theme } = useTheme()
  const [query, setQuery] = useState('')
  const [aiLinks, setAiLinks] = useState(true)
  const [toast, setToast] = useState('')

  useEffect(() => {
    latest.current = { data, onMove, onOpen }
  })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const scene = new GraphScene(
      canvas,
      variant,
      latest.current.data,
      readColors(),
      {
        select: (key) => {
          if (key) latest.current.onOpen(key)
        },
        move: (key, category) => {
          const now = latest.current.data
          const name = now.items.find((entry) => entry.key === key)?.name
          const where = now.categories.find((c) => c.id === category)?.name
          latest.current.onMove(key, category)
          setToast(`Moved ${name} to ${where}`)
        },
      },
    )
    sceneRef.current = scene
    if (import.meta.env.MODE === 'emulator') Object.assign(canvas, { scene }) // Previews and e2e read positions.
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
    sceneRef.current?.select(openKey)
  }, [openKey])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(''), 2600)
    return () => window.clearTimeout(id)
  }, [toast])

  // Theme colors for the legend (the theme is in the render's dependencies
  // through useTheme); the scene reads its own copy.
  const colors = readColors()
  const rgb = (c: readonly number[]) => `rgb(${c.join(',')})`
  const aiName = new Map(data.ais.map((ai) => [ai.id, ai.name]))

  const control =
    'grid size-10 place-items-center border border-[var(--st-line)] bg-[color-mix(in_srgb,var(--st-ground)_80%,transparent)] text-[var(--st-text)] backdrop-blur hover:bg-[var(--st-hover)] focus-visible:outline-2 focus-visible:outline-[var(--st-focus)]'
  const hidden =
    'sr-only focus:not-sr-only focus:absolute focus:top-16 focus:left-3 focus:z-10 focus:bg-[var(--st-text)] focus:px-3 focus:py-2 focus:text-sm focus:text-[var(--st-tile-ink)]'

  return (
    <section
      aria-label={`${LOOK_LABEL[variant]} view of your items`}
      className={cn(
        'relative isolate overflow-hidden border border-[var(--st-line)] bg-[#0d0c10] text-[var(--st-text)]',
        className,
      )}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 block cursor-grab"
      />

      {/* The keyboard and screen reader path to every node. */}
      <ul aria-label="Categories and items">
        {data.categories.map((category) => {
          const mine = data.items.filter(
            (item) => item.category === category.id,
          )
          return (
            <li key={category.id}>
              <button
                type="button"
                className={hidden}
                onFocus={() =>
                  sceneRef.current?.highlight(`hub:${category.id}`)
                }
                onBlur={() => sceneRef.current?.highlight(null)}
                onClick={() => sceneRef.current?.zoomTo(`hub:${category.id}`)}
              >
                {category.name}, {mine.length}{' '}
                {mine.length === 1 ? 'item' : 'items'}. Zoom in
              </button>
              <ul aria-label={category.name}>
                {mine.map((item) => (
                  <li key={item.key}>
                    <button
                      type="button"
                      className={hidden}
                      onFocus={() => sceneRef.current?.highlight(item.key)}
                      onBlur={() => sceneRef.current?.highlight(null)}
                      onClick={() => onOpen(item.key)}
                    >
                      {item.name}, {KIND_WORD[item.kind]},{' '}
                      {item.ais.map((id) => aiName.get(id)).join(' + ') ||
                        'on the bench'}
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>

      {/* Search */}
      <label className="absolute top-3 left-3 flex h-10 w-[min(16rem,calc(100%-5.5rem))] items-center gap-2 border border-[var(--st-line)] bg-[color-mix(in_srgb,var(--st-ground)_80%,transparent)] px-3 backdrop-blur focus-within:border-[var(--st-focus)]">
        <Search className="size-4 text-[var(--st-muted)]" aria-hidden="true" />
        <span className="sr-only">Find an item</span>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find an item"
          className="min-w-0 flex-1 bg-transparent text-sm text-[var(--st-text)] outline-none placeholder:text-[var(--st-muted)]"
        />
      </label>

      {variant === 'constellation' && (
        <button
          type="button"
          aria-pressed={aiLinks}
          onClick={() => {
            setAiLinks(!aiLinks)
            sceneRef.current?.setOption('showAiLinks', !aiLinks)
          }}
          className="absolute top-3 right-3 flex h-10 items-center gap-2 border border-[var(--st-line)] bg-[color-mix(in_srgb,var(--st-ground)_80%,transparent)] px-3 text-sm text-[var(--st-text)] backdrop-blur hover:bg-[var(--st-hover)] focus-visible:outline-2 focus-visible:outline-[var(--st-focus)] max-sm:hidden"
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

      <p className="pointer-events-none absolute top-6 left-1/2 hidden -translate-x-1/2 text-xs whitespace-nowrap text-[var(--st-muted)] xl:block">
        {HINT[variant]}
      </p>
      <p className="pointer-events-none absolute top-16 left-3 text-xs text-[var(--st-muted)] sm:hidden">
        {variant === 'map'
          ? 'Drag to scroll · Pinch to zoom'
          : 'Tap a category to zoom in · Pinch to zoom'}
      </p>

      {/* Legend */}
      <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-x-4 gap-y-1 border border-[var(--st-line)] bg-[color-mix(in_srgb,var(--st-ground)_80%,transparent)] px-3 py-2 font-mono text-[11px] tracking-wider uppercase backdrop-blur max-sm:hidden">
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
          <span key={ai.id} className="flex items-center gap-1.5">
            <i
              className="block size-2.5 border"
              style={{ borderColor: rgb(parseColor(ai.color)) }}
            />
            {ai.name}
          </span>
        ))}
      </div>

      {/* Zoom */}
      <div className="absolute right-3 bottom-3 flex flex-col gap-1.5">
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
    </section>
  )
}
