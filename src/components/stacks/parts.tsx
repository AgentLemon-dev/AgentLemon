/**
 * Small pieces shared by the Stacks screens: stack tiles, kind marks, the
 * "Move to" menu, the dialog frame, and the split bar.
 */
import { Info, X } from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { cn } from '@/components/ui'
import { lockBodyScroll } from '@/lib/scrollLock'
import {
  APP_LABELS,
  councilParts,
  isDetectable,
  monogram,
  ruleLabel,
  rulesFor,
  stackById,
  stackName,
  type StackCouncilMember,
} from '@/lib/stacks'
import { LIVE_INFO, LIVE_LABEL, LIVE_STATE_NOTE, type LiveStatus } from './live'
import type {
  ItemKey,
  ItemKind,
  Stack,
  StackColor,
  StacksDoc,
} from '@/types/stack'

export function stackColor(color: StackColor): string {
  return `var(--st-c-${color})`
}

export const KIND_LABEL: Record<ItemKind, string> = {
  skill: 'Skill',
  agent: 'Agent',
  council: 'Council',
}

export const KIND_COLOR: Record<ItemKind, string> = {
  skill: 'var(--st-kind-skill)',
  agent: 'var(--st-kind-agent)',
  council: 'var(--st-kind-council)',
}

/** The filled stack tile with its two-letter monogram. */
export function StackTile({
  stack,
  size = 'md',
  className,
}: {
  stack: Pick<Stack, 'name' | 'color'>
  size?: 'sm' | 'md' | 'lg'
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-grid shrink-0 place-items-center rounded-lg font-mono font-semibold',
        size === 'sm' && 'size-6 text-[11px]',
        size === 'md' && 'size-9 text-sm',
        size === 'lg' && 'size-12 text-base',
        className,
      )}
      style={{
        backgroundColor: stackColor(stack.color),
        color: 'var(--st-tile-ink)',
      }}
    >
      {monogram(stack.name)}
    </span>
  )
}

/** The kind square. Always shown next to the kind's word. */
export function KindMark({
  kind,
  className,
}: {
  kind: ItemKind
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-3 shrink-0',
        kind === 'skill' && 'rounded-full',
        kind === 'agent' && 'rotate-45 rounded-[2px]',
        kind === 'council' && 'st-hex',
        className,
      )}
      style={{ backgroundColor: KIND_COLOR[kind] }}
    />
  )
}

export function relativeTime(at: string | undefined, now: number): string {
  if (!at) return ''
  const ms = now - Date.parse(at)
  if (Number.isNaN(ms)) return ''
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}

export function readStatus(stack: Stack, now: number): string {
  return stack.last_read_at
    ? `${stack.name} last checked for its items ${relativeTime(stack.last_read_at, now)}`
    : // Loading an item does not count: only get_my_stack reads the stack.
      `${stack.name} has not checked for its items yet`
}

export function autoFillText(doc: StacksDoc, stack: Stack): string {
  const rules = rulesFor(doc, stack.id)
  return rules.length
    ? `Auto-fills from: ${rules.map(({ when }) => ruleLabel(when)).join(', ')}`
    : 'Filled by hand'
}

export function undetectableNote(stack: Pick<Stack, 'app'>): string | null {
  return isDetectable(stack.app)
    ? null
    : `AgentLemon can't tell yet when you save from ${APP_LABELS[stack.app]}, so those saves show as No AI yet. You can mark them for this AI.`
}

/** Focusable elements inside a container, in order. */
function focusables(root: HTMLElement) {
  return [
    ...root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ].filter(
    (element) =>
      element.offsetParent !== null || element === document.activeElement,
  )
}

/** Keep Tab inside `root`. */
function trapTab(event: React.KeyboardEvent, root: HTMLElement | null) {
  if (event.key !== 'Tab' || !root) return
  const list = focusables(root)
  if (!list.length) return
  const first = list[0]
  const last = list[list.length - 1]
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

/**
 * A modal dialog: scrim, Escape to close, focus moves in on open and back
 * to where it was on close, the page behind does not scroll.
 */
export function Dialog({
  title,
  caption,
  onClose,
  children,
  footer,
  tone = 'site',
  size = 'md',
  placement = 'center',
  busy = false,
}: {
  title: ReactNode
  caption?: ReactNode
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** "map" uses the always-dark map ground. */
  tone?: 'site' | 'map'
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** "sheet" docks to the bottom (phones). */
  placement?: 'center' | 'sheet'
  busy?: boolean
}) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const release = lockBodyScroll()
    const target = panel.current
    const first =
      target &&
      focusables(target).find((el) => el.dataset.autofocus !== undefined)
    ;(first ?? target)?.focus()
    return () => {
      release()
      before?.focus?.()
    }
  }, [])

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex justify-center',
        placement === 'sheet' ? 'items-end' : 'items-center p-4',
      )}
    >
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-scrim/75 backdrop-blur-[3px]"
        onClick={() => {
          if (!busy) close.current()
        }}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (!busy && event.key === 'Escape') {
            event.stopPropagation()
            close.current()
          }
          trapTab(event, panel.current)
        }}
        className={cn(
          'relative flex max-h-[min(92dvh,56rem)] w-full flex-col overflow-hidden shadow-lift outline-none',
          placement === 'sheet' ? 'rounded-t-3xl' : 'rounded-3xl',
          tone === 'map' ? 'st-map st-motion' : 'bg-surface text-fg',
          size === 'sm' && 'max-w-md',
          size === 'md' && 'max-w-xl',
          size === 'lg' && 'max-w-4xl',
          size === 'xl' && 'max-w-7xl',
        )}
      >
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-3">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="break-words text-xl font-semibold tracking-normal"
            >
              {title}
            </h2>
            {caption && (
              <p
                className={cn(
                  'mt-0.5 text-sm',
                  tone === 'map' ? 'st-muted' : 'text-fg-muted',
                )}
              >
                {caption}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!busy) close.current()
            }}
            aria-label="Close"
            disabled={busy}
            className={cn(
              'grid size-10 shrink-0 place-items-center rounded-full transition',
              tone === 'map'
                ? 'st-muted hover:opacity-80'
                : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
            )}
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-4">
          {children}
        </div>
        {footer && (
          <div
            className={cn(
              'flex flex-wrap items-center justify-end gap-3 border-t px-6 py-4',
              tone === 'map' ? 'border-[var(--st-line)]' : 'border-line',
            )}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

export interface MoveTarget {
  key: ItemKey
  /** The stack the item was picked from, or null for the bench. */
  from: string | null
  name: string
  /** Where the menu opens. */
  anchor: { x: number; y: number }
}

/**
 * The "Move to" menu: the other stacks, then "Also keep in {current}", which
 * turns a move into a copy. Works the same from the board and the map.
 */
export function MoveMenu({
  doc,
  target,
  onMove,
  onRemove,
  onClose,
}: {
  doc: StacksDoc
  target: MoveTarget
  onMove: (to: string, copy: boolean) => void
  onRemove: (() => void) | null
  onClose: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  const [keep, setKeep] = useState(false)
  const [position, setPosition] = useState<CSSProperties>({
    left: target.anchor.x,
    top: target.anchor.y,
  })
  const current = target.from ? stackById(doc, target.from) : undefined
  const placed = doc.placements[target.key]?.stacks ?? []
  const others = doc.stacks.filter(
    (stack) => stack.id !== target.from && !placed.includes(stack.id),
  )
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const element = menu.current
    if (!element) return
    const { width, height } = element.getBoundingClientRect()
    const margin = 12
    setPosition({
      left: Math.max(
        margin,
        Math.min(target.anchor.x, window.innerWidth - width - margin),
      ),
      top: Math.max(
        margin,
        Math.min(target.anchor.y, window.innerHeight - height - margin),
      ),
    })
    element.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [target.anchor.x, target.anchor.y])

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) close.current()
    }
    const away = () => close.current()
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', away)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', away)
      before?.focus?.()
    }
  }, [])

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      close.current()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [
      ...(menu.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"], [role="menuitemcheckbox"]',
      ) ?? []),
    ]
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next =
      event.key === 'ArrowDown'
        ? (index + 1) % items.length
        : (index - 1 + items.length) % items.length
    items[next]?.focus()
  }

  const itemClass =
    'flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-fg hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent-fg'

  return (
    <div
      ref={menu}
      role="menu"
      aria-label={`Move ${target.name} to`}
      onKeyDown={onKeyDown}
      className="fixed z-50 w-72 rounded-2xl border border-line bg-surface p-2 shadow-lift"
      style={position}
    >
      <p className="px-3 pt-1 pb-2 text-xs font-semibold uppercase tracking-wider text-fg-muted">
        Move {target.name} to
      </p>
      {others.length === 0 && (
        <p className="px-3 py-2 text-sm text-fg-muted">
          It is on every stack already.
        </p>
      )}
      {others.map((stack) => (
        <button
          key={stack.id}
          type="button"
          role="menuitem"
          className={itemClass}
          onClick={() => onMove(stack.id, keep)}
        >
          <StackTile stack={stack} size="sm" />
          <span className="min-w-0 flex-1 truncate">{stack.name}</span>
          <span className="text-xs text-fg-muted">{APP_LABELS[stack.app]}</span>
        </button>
      ))}
      {current && others.length > 0 && (
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={keep}
          className={cn(itemClass, 'mt-1 border-t border-line pt-3')}
          onClick={() => setKeep((value) => !value)}
        >
          <span
            aria-hidden="true"
            className={cn(
              'grid size-5 place-items-center rounded-md border-2 border-line text-xs font-bold',
              keep && 'border-accent bg-accent text-accent-ink',
            )}
          >
            {keep ? '✓' : ''}
          </span>
          Also keep in {current.name}
        </button>
      )}
      {onRemove && current && (
        <button
          type="button"
          role="menuitem"
          className={cn(itemClass, 'text-fg-muted')}
          onClick={onRemove}
        >
          Take it off {current.name}
        </button>
      )}
    </div>
  )
}

/** Stage-by-stage stacks for a council: one segment per stage. */
export function councilStageStacks(
  doc: StacksDoc,
  council: { id: string; members: readonly StackCouncilMember[] },
) {
  return councilParts(doc, council).stages.map((stage) => ({
    order: stage.order,
    stacks: stage.stacks,
    members: stage.members,
  }))
}

/** The thin segmented bar on a split council row. */
export function SplitBar({
  doc,
  council,
  current,
  className,
}: {
  doc: StacksDoc
  council: { id: string; members: readonly StackCouncilMember[] }
  current?: string
  className?: string
}) {
  const stages = councilStageStacks(doc, council)
  return (
    <div aria-hidden="true" className={cn('flex gap-1', className)}>
      {stages.map((stage) => {
        const stack = stage.stacks[0] ? stackById(doc, stage.stacks[0]) : null
        const mine = current !== undefined && stage.stacks.includes(current)
        return (
          <span
            key={stage.order}
            className={cn(
              'h-1.5 flex-1 rounded-full',
              mine && 'outline-2 outline-offset-1 outline-fg',
              !stack && 'border border-dashed border-line',
            )}
            style={
              stack
                ? stage.stacks.length > 1
                  ? {
                      background: `linear-gradient(90deg, ${stage.stacks
                        .map((id) =>
                          stackColor(stackById(doc, id)?.color ?? 'ink'),
                        )
                        .join(', ')})`,
                    }
                  : { backgroundColor: stackColor(stack.color) }
                : undefined
            }
          />
        )
      })}
    </div>
  )
}

/** "Stage 1 here · stage 2 on ChatGPT" for a split council on one stack. */
export function splitLine(
  doc: StacksDoc,
  council: { id: string; members: readonly StackCouncilMember[] },
  current: string,
): string {
  return councilStageStacks(doc, council)
    .map((stage) => {
      if (!stage.stacks.length) return `stage ${stage.order} has no stack`
      if (stage.stacks.includes(current) && stage.stacks.length === 1)
        return `stage ${stage.order} here`
      const elsewhere = stage.stacks
        .filter((id) => id !== current)
        .map((id) => stackName(doc, id))
      return stage.stacks.includes(current)
        ? `stage ${stage.order} here and on ${elsewhere.join(' and ')}`
        : `stage ${stage.order} on ${elsewhere.join(' and ')}`
    })
    .join(' · ')
    .replace(/^s/, 'S')
}

/** The polite live region every move is announced in. */
export function LiveRegion({ text }: { text: string }) {
  return (
    <p aria-live="polite" role="status" className="sr-only">
      {text}
    </p>
  )
}

export function Sparkline({
  values,
  className,
  color = 'currentColor',
}: {
  values: readonly number[]
  className?: string
  color?: string
}) {
  const max = Math.max(1, ...values)
  const step = values.length > 1 ? 100 / (values.length - 1) : 100
  const points = values
    .map((value, index) => `${index * step},${28 - (value / max) * 24}`)
    .join(' ')
  return (
    <svg
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      aria-hidden="true"
      className={className}
    >
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
    </svg>
  )
}

const LIVE_DOT: Record<LiveStatus, string> = {
  live: 'var(--st-council)',
  connecting: 'var(--st-muted)',
  paused: 'var(--st-muted)',
  offline: 'var(--st-warn)',
}

/**
 * The Live chip: "Live" only while the listener is connected, "Paused"
 * while the tab is hidden, "Offline" after an error. Hover, focus or tap it
 * for what it can and cannot see.
 */
export function LiveChip({
  status,
  tone,
}: {
  status: LiveStatus
  tone: 'map' | 'site'
}) {
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [pinned, setPinned] = useState(false)
  const tipId = useId()
  const open = hovered || focused || pinned
  return (
    <span
      className="st-motion relative inline-flex"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        aria-describedby={tipId}
        aria-expanded={open}
        onClick={() => setPinned((value) => !value)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false)
          setPinned(false)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !open) return
          event.stopPropagation()
          setPinned(false)
          setHovered(false)
          setFocused(false)
        }}
        className={cn(
          'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-mono text-[11px] tracking-[0.08em] uppercase transition',
          tone === 'map'
            ? 'border text-[var(--st-text)] hover:bg-[var(--st-line)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--st-lemon)]'
            : 'bg-surface-2 text-fg hover:bg-page focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg',
        )}
        style={
          tone === 'map'
            ? {
                borderColor:
                  status === 'live' ? 'var(--st-council)' : 'var(--st-line)',
              }
            : undefined
        }
      >
        <span
          aria-hidden="true"
          className={cn(
            'size-2 rounded-full',
            status === 'live' && 'st-live-dot',
          )}
          style={{ backgroundColor: LIVE_DOT[status] }}
        />
        {LIVE_LABEL[status]}
        <Info className="size-3 opacity-70" aria-hidden="true" />
      </button>
      <span
        id={tipId}
        role="tooltip"
        hidden={!open}
        data-own-look={tone === 'map' ? '' : undefined}
        className={cn(
          'absolute top-full left-0 z-40 mt-2 w-72 rounded-2xl p-3 text-left text-xs leading-5 font-normal tracking-normal normal-case',
          // Solid, not glass: a blur inside the glass header does not blur.
          tone === 'map'
            ? 'border border-[var(--st-line)] bg-[var(--st-espresso)] text-[var(--st-text)] shadow-lift'
            : 'border border-line bg-surface text-fg shadow-lift',
        )}
      >
        <span className="block">{LIVE_INFO}</span>
        <span
          className={cn(
            'mt-2 block',
            tone === 'map' ? 'st-muted' : 'text-fg-muted',
          )}
        >
          {LIVE_STATE_NOTE[status]}
        </span>
      </span>
    </span>
  )
}

/** Pill classes for a small chip on the site theme. */
export const chipClass =
  'inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-fg'

export const quietButtonClass =
  'inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-fg-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent-fg'
