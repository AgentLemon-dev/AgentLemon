/**
 * Split a council across stacks. md and up get the visual lane editor
 * (stacks down, stages across, drag member cards); phones get the form.
 * Saving writes only placements[council:id].members. The council record
 * itself never changes.
 */
import { GripVertical } from 'lucide-react'
import { useMemo, useState, type DragEvent } from 'react'
import { cn, primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import {
  APP_LABELS,
  capabilityChecks,
  councilBriefLine,
  councilParts,
  itemKey,
  memberKey,
  memberStack,
  setCouncilSplit,
  splitWarnings,
  stackById,
  stackName,
  type SplitWarning,
} from '@/lib/stacks'
import type { Placement, Stack, StacksDoc } from '@/types/stack'
import { Dialog, KIND_LABEL, readStatus, stackColor, StackTile } from './parts'
import type { CouncilItem, LoadedItem } from './useStacks'

type Draft = Record<string, string>

const LANE_W = 200
const COL_W = 250
const HEAD_H = 56
/** One member card plus the gap under it. */
const CARD_H = 100
const MIN_ROW = 128
const MEMBER_TYPE = 'application/x-agentlemon-council-member'

function initialDraft(doc: StacksDoc, council: CouncilItem): Draft {
  const placement = doc.placements[itemKey('council', council.id)]
  const draft: Draft = {}
  for (const member of council.members) {
    const key = memberKey(member)
    const stack = memberStack(doc, placement, key)
    if (stack) draft[key] = stack
  }
  return draft
}

function draftPlacement(
  doc: StacksDoc,
  council: CouncilItem,
  draft: Draft,
): Placement {
  const current = doc.placements[itemKey('council', council.id)]
  return {
    stacks: [...new Set(Object.values(draft))],
    placed_by: 'user',
    members: draft,
    updated_at: current?.updated_at ?? new Date(0).toISOString(),
  }
}

function stageOrders(council: CouncilItem) {
  return [...new Set(council.members.map(({ order }) => order))].sort(
    (a, b) => a - b,
  )
}

/** Quick sets: whole council on one stack, by stage, by member. */
function quickSets(doc: StacksDoc, council: CouncilItem, lanes: string[]) {
  const pool = lanes.length >= 2 ? lanes : doc.stacks.map(({ id }) => id)
  const orders = stageOrders(council)
  return [
    ...doc.stacks.map((stack) => ({
      label: `Whole council on ${stack.name}`,
      draft: Object.fromEntries(
        council.members.map((member) => [memberKey(member), stack.id]),
      ),
    })),
    ...(pool.length >= 2
      ? [
          {
            label: 'Split by stage',
            draft: Object.fromEntries(
              council.members.map((member) => [
                memberKey(member),
                pool[orders.indexOf(member.order) % pool.length],
              ]),
            ),
          },
          {
            label: 'Split by member',
            draft: Object.fromEntries(
              council.members.map((member, index) => [
                memberKey(member),
                pool[index % pool.length],
              ]),
            ),
          },
        ]
      : []),
  ]
}

function Checks({
  warnings,
  checks,
  preview,
  tone,
}: {
  warnings: SplitWarning[]
  checks: string[]
  preview: SplitWarning[]
  tone: 'map' | 'site'
}) {
  const muted = tone === 'map' ? 'st-muted' : 'text-fg-muted'
  return (
    <section aria-labelledby="split-checks-heading">
      <h3
        id="split-checks-heading"
        className={cn('text-xs font-semibold tracking-wider uppercase', muted)}
      >
        Checks
      </h3>
      <ul className="mt-2 space-y-1.5 text-sm" aria-live="polite">
        {preview.map((warning) => (
          <li key={`p-${warning.message}`} className="flex gap-2">
            <span
              aria-hidden="true"
              style={{ color: 'var(--st-lemon)' }}
              className="font-bold"
            >
              →
            </span>
            <span>Preview: {warning.message}</span>
          </li>
        ))}
        {warnings.map((warning) => (
          <li key={warning.message} className="flex gap-2">
            <span
              aria-hidden="true"
              className={
                tone === 'site' ? 'text-warning-text font-bold' : 'font-bold'
              }
              style={tone === 'map' ? { color: 'var(--st-warn)' } : undefined}
            >
              !
            </span>
            <span>{warning.message}</span>
          </li>
        ))}
        {checks.map((check) => (
          <li key={check} className="flex gap-2">
            <span
              aria-hidden="true"
              className={
                tone === 'site' ? 'text-success-text font-bold' : 'font-bold'
              }
              style={
                tone === 'map' ? { color: 'var(--st-council)' } : undefined
              }
            >
              ✓
            </span>
            <span>{check}</span>
          </li>
        ))}
        {!warnings.length && !checks.length && !preview.length && (
          <li className={muted}>No problems found.</li>
        )}
      </ul>
    </section>
  )
}

function Briefs({
  doc,
  next,
  council,
  tone,
}: {
  doc: StacksDoc
  next: StacksDoc
  council: CouncilItem
  tone: 'map' | 'site'
}) {
  const involved = councilParts(next, council).by_stack.map(
    ({ stack }) => stack,
  )
  return (
    <section aria-labelledby="split-briefs-heading" className="space-y-3">
      <h3
        id="split-briefs-heading"
        className={cn(
          'text-xs font-semibold tracking-wider uppercase',
          tone === 'map' ? 'st-muted' : 'text-fg-muted',
        )}
      >
        What each AI is told
      </h3>
      {involved.map((id) => {
        const line = councilBriefLine(next, id, council) ?? ''
        const before = councilBriefLine(doc, id, council)
        const changed = line !== before
        return (
          <div key={id} className="st-code overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--st-line)] px-3 py-1.5 text-xs">
              <span>What {stackName(next, id)} is told</span>
              {changed && (
                <span
                  className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
                  style={{
                    backgroundColor: 'var(--st-lemon)',
                    color: 'var(--st-tile-ink)',
                  }}
                >
                  NEW
                </span>
              )}
            </div>
            <pre className="px-3 py-2 text-xs whitespace-pre-wrap">
              <code>{line}</code>
            </pre>
          </div>
        )
      })}
    </section>
  )
}

function StackRadios({
  doc,
  name,
  value,
  onChange,
  label,
}: {
  doc: StacksDoc
  name: string
  value: string | undefined
  onChange: (stack: string) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
      {doc.stacks.map((stack) => {
        const checked = value === stack.id
        return (
          <label
            key={stack.id}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-fg',
              checked
                ? 'border-fg bg-fg text-page'
                : 'border-line text-fg hover:bg-surface-2',
            )}
          >
            <input
              type="radio"
              name={name}
              value={stack.id}
              checked={checked}
              onChange={() => onChange(stack.id)}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full"
              style={{ backgroundColor: stackColor(stack.color) }}
            />
            {stack.name}
          </label>
        )
      })}
    </div>
  )
}

function FormBody({
  doc,
  council,
  draft,
  setMember,
}: {
  doc: StacksDoc
  council: CouncilItem
  draft: Draft
  setMember: (key: string, stack: string) => void
}) {
  const orders = stageOrders(council)
  return (
    <div className="space-y-3">
      {orders.map((order, index) => {
        const members = council.members.filter((m) => m.order === order)
        const here = [...new Set(members.map((m) => draft[memberKey(m)]))]
        const nextOrder = orders[index + 1]
        const nextStacks =
          nextOrder === undefined
            ? []
            : [
                ...new Set(
                  council.members
                    .filter((m) => m.order === nextOrder)
                    .map((m) => draft[memberKey(m)]),
                ),
              ]
        const changes = here
          .filter(Boolean)
          .flatMap((a) =>
            nextStacks.filter((b) => b && b !== a).map((b) => [a, b] as const),
          )
        return (
          <div key={order}>
            <fieldset className="rounded-2xl bg-page p-4">
              <legend className="sr-only">Stage {order}</legend>
              <p className="text-sm font-semibold text-fg" aria-hidden="true">
                Stage {order} · These run together
              </p>
              <ul className="mt-3 space-y-3">
                {members.map((member) => {
                  const key = memberKey(member)
                  return (
                    <li key={key}>
                      <p className="text-sm">
                        <span className="font-mono text-fg">
                          {member.ref.id}
                        </span>{' '}
                        <span className="text-fg-muted">
                          {KIND_LABEL[member.ref.kind]} · {member.role}
                        </span>
                      </p>
                      <div className="mt-1.5">
                        <StackRadios
                          doc={doc}
                          name={`split-${key}`}
                          value={draft[key]}
                          onChange={(stack) => setMember(key, stack)}
                          label={`AI for ${member.ref.id}`}
                        />
                      </div>
                    </li>
                  )
                })}
              </ul>
            </fieldset>
            {changes.map(([a, b]) => (
              <p
                key={`${a}-${b}`}
                className="my-2 rounded-xl border border-dashed border-line px-4 py-2 text-xs text-fg-muted"
              >
                Handoff: {stackName(doc, a)} to {stackName(doc, b)}
              </p>
            ))}
          </div>
        )
      })}
    </div>
  )
}

function LaneBody({
  doc,
  council,
  draft,
  lanes,
  addLane,
  setMember,
  dragging,
  setDragging,
  over,
  setOver,
  now,
}: {
  doc: StacksDoc
  council: CouncilItem
  draft: Draft
  lanes: string[]
  addLane: (stack: string) => void
  setMember: (key: string, stack: string) => void
  dragging: string | null
  setDragging: (key: string | null) => void
  over: string | null
  setOver: (lane: string | null) => void
  now: number
}) {
  const orders = stageOrders(council)
  const parts = councilParts(
    {
      ...doc,
      placements: {
        ...doc.placements,
        [itemKey('council', council.id)]: draftPlacement(doc, council, draft),
      },
    },
    council,
  )
  const laneStacks = lanes
    .map((id) => stackById(doc, id))
    .filter((stack): stack is Stack => !!stack)
  const rowOf = (id: string) => laneStacks.findIndex((stack) => stack.id === id)
  const width = LANE_W + orders.length * COL_W
  // Each lane is as tall as its fullest cell, so no card is ever clipped.
  const rowHeights = laneStacks.map((stack) =>
    Math.max(
      MIN_ROW,
      ...orders.map(
        (order) =>
          council.members.filter(
            (member) =>
              member.order === order && draft[memberKey(member)] === stack.id,
          ).length *
            CARD_H +
          28,
      ),
    ),
  )
  const rowTops = rowHeights.reduce<number[]>(
    (tops, _, index) => [
      ...tops,
      index === 0 ? HEAD_H : tops[index - 1] + rowHeights[index - 1],
    ],
    [],
  )
  const rowMiddle = (row: number) => rowTops[row] + (rowHeights[row] - 8) / 2
  const height = HEAD_H + rowHeights.reduce((sum, value) => sum + value, 0)
  const unused = doc.stacks.filter((stack) => !lanes.includes(stack.id))

  function drop(event: DragEvent, lane: string) {
    const key = event.dataTransfer.getData(MEMBER_TYPE)
    setOver(null)
    setDragging(null)
    if (!key) return
    event.preventDefault()
    setMember(key, lane)
  }

  return (
    <div>
      <div className="overflow-x-auto pb-2">
        <div className="relative" style={{ width, height }}>
          {/* Stage headers */}
          {orders.map((order, index) => (
            <p
              key={order}
              className="st-muted absolute font-mono text-[11px] tracking-[0.12em]"
              style={{
                left: LANE_W + index * COL_W + 12,
                top: 8,
                width: COL_W - 24,
              }}
            >
              STAGE {order} ·{' '}
              {index === 0
                ? 'RUN TOGETHER'
                : `GETS STAGE ${orders[index - 1]}'S OUTPUT`}
            </p>
          ))}
          {/* Dividers */}
          {orders.slice(1).map((order, index) => (
            <span
              key={order}
              aria-hidden="true"
              className="absolute w-0 border-l border-dashed"
              style={{
                left: LANE_W + (index + 1) * COL_W,
                top: HEAD_H - 8,
                height: height - HEAD_H + 8,
                borderColor: 'var(--st-line)',
              }}
            />
          ))}
          {/* Lanes */}
          {laneStacks.map((stack, row) => {
            const color = stackColor(stack.color)
            return (
              <div
                key={stack.id}
                className="absolute flex"
                style={{
                  left: 0,
                  top: rowTops[row],
                  width,
                  height: rowHeights[row] - 8,
                }}
              >
                <div
                  className="st-glass flex shrink-0 items-center gap-2.5 rounded-2xl px-3"
                  style={{
                    width: LANE_W - 12,
                    backgroundColor: `color-mix(in srgb, ${color} 16%, var(--st-glass))`,
                    borderColor: `color-mix(in srgb, ${color} 45%, transparent)`,
                  }}
                >
                  <span className="relative grid size-9 shrink-0 place-items-center">
                    <svg
                      aria-hidden="true"
                      width="36"
                      height="36"
                      className="st-spin-badge absolute inset-0"
                    >
                      <circle
                        cx="18"
                        cy="18"
                        r="16"
                        fill="none"
                        stroke={color}
                        strokeWidth="1.5"
                        strokeDasharray="10 5"
                      />
                    </svg>
                    <StackTile stack={stack} size="sm" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">
                      {stack.name}
                    </span>
                    <span className="st-muted block truncate text-[11px]">
                      {readStatus(stack, now)}
                    </span>
                  </span>
                </div>
                {orders.map((order) => {
                  const cell = `${stack.id}|${order}`
                  const members = council.members.filter(
                    (member) =>
                      member.order === order &&
                      draft[memberKey(member)] === stack.id,
                  )
                  const glowing = over === cell
                  return (
                    <div
                      key={order}
                      onDragOver={(event) => {
                        if (!event.dataTransfer.types.includes(MEMBER_TYPE))
                          return
                        event.preventDefault()
                        setOver(cell)
                      }}
                      onDragLeave={(event) => {
                        if (
                          !event.currentTarget.contains(
                            event.relatedTarget as Node,
                          )
                        )
                          setOver(null)
                      }}
                      onDrop={(event) => drop(event, stack.id)}
                      className="mx-2 flex flex-col gap-2 rounded-2xl p-1.5 transition"
                      style={{
                        width: COL_W - 16,
                        marginLeft: 12,
                        boxShadow: glowing
                          ? `0 0 0 2px ${color}, 0 0 24px color-mix(in srgb, ${color} 50%, transparent)`
                          : undefined,
                        backgroundColor: glowing
                          ? `color-mix(in srgb, ${color} 12%, transparent)`
                          : undefined,
                      }}
                    >
                      {members.map((member) => {
                        const key = memberKey(member)
                        const lifted = dragging === key
                        return (
                          <div
                            key={key}
                            draggable
                            onDragStart={(event) => {
                              event.dataTransfer.setData(MEMBER_TYPE, key)
                              event.dataTransfer.effectAllowed = 'move'
                              setDragging(key)
                            }}
                            onDragEnd={() => {
                              setDragging(null)
                              setOver(null)
                            }}
                            className={cn(
                              'st-glass flex cursor-grab items-start gap-2 p-2.5 transition active:cursor-grabbing',
                              lifted && 'border-dashed opacity-40',
                            )}
                            style={{
                              borderColor: color,
                              boxShadow: `0 0 14px color-mix(in srgb, ${color} 35%, transparent)`,
                            }}
                          >
                            <GripVertical
                              aria-hidden="true"
                              className="st-muted mt-0.5 size-4 shrink-0"
                            />
                            <span
                              aria-hidden="true"
                              className={cn(
                                'mt-1 block shrink-0',
                                member.ref.kind === 'skill'
                                  ? 'size-3 rounded-full'
                                  : 'st-diamond size-2.5 rounded-[2px]',
                              )}
                              style={{
                                backgroundColor:
                                  member.ref.kind === 'skill'
                                    ? 'var(--st-lemon)'
                                    : 'var(--st-agent)',
                              }}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-mono text-xs">
                                {member.ref.id}
                              </span>
                              <span className="st-muted block truncate text-[11px]">
                                {KIND_LABEL[member.ref.kind]} · {member.role}
                              </span>
                              <label className="mt-1 flex items-center gap-1 text-[11px]">
                                <span className="sr-only">
                                  AI for {member.ref.id}
                                </span>
                                <span aria-hidden="true" className="st-muted">
                                  Run on
                                </span>
                                <select
                                  value={draft[key] ?? ''}
                                  onChange={(event) =>
                                    setMember(key, event.target.value)
                                  }
                                  className="rounded-md border border-[var(--st-line)] bg-[var(--st-espresso)] px-1 py-0.5 text-[11px]"
                                >
                                  {doc.stacks.map((option) => (
                                    <option key={option.id} value={option.id}>
                                      {option.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            </span>
                          </div>
                        )
                      })}
                      {members.length === 0 && (
                        <p
                          className="st-muted grid flex-1 place-items-center rounded-xl border border-dashed px-2 text-center text-xs"
                          style={{ borderColor: 'var(--st-line)' }}
                        >
                          {dragging
                            ? `Drop here to run it on ${stack.name}`
                            : 'Nothing here'}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
          {/* Handoff connectors */}
          <svg
            aria-hidden="true"
            width={width}
            height={height}
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            {parts.handoffs.map((handoff) => {
              const from = rowOf(handoff.from_stack)
              const to = rowOf(handoff.to_stack)
              const col = orders.indexOf(handoff.from_stage)
              if (from < 0 || to < 0 || col < 0) return null
              const x1 = LANE_W + (col + 1) * COL_W - 10
              const y1 = rowMiddle(from)
              const x2 = LANE_W + (col + 1) * COL_W + 16
              const y2 = rowMiddle(to)
              const d = `M${x1} ${y1} C${x1 + 60} ${y1}, ${x2 - 60} ${y2}, ${x2} ${y2}`
              const id = `st-handoff-${handoff.from_stack}-${handoff.to_stack}-${handoff.from_stage}`
              const a = stackById(doc, handoff.from_stack)
              const b = stackById(doc, handoff.to_stack)
              return (
                <g key={id}>
                  <defs>
                    <linearGradient
                      id={id}
                      gradientUnits="userSpaceOnUse"
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                    >
                      <stop
                        offset="0"
                        stopColor={stackColor(a?.color ?? 'ink')}
                      />
                      <stop
                        offset="1"
                        stopColor={stackColor(b?.color ?? 'ink')}
                      />
                    </linearGradient>
                  </defs>
                  <path
                    d={d}
                    fill="none"
                    stroke={`url(#${id})`}
                    strokeWidth="8"
                    opacity="0.35"
                    filter="url(#st-split-glow)"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={`url(#${id})`}
                    strokeWidth="2.5"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke="var(--st-text)"
                    strokeWidth="1.2"
                    className="st-flow"
                  />
                </g>
              )
            })}
            <defs>
              <filter id="st-split-glow">
                <feGaussianBlur stdDeviation="4" />
              </filter>
            </defs>
          </svg>
          {parts.handoffs.map((handoff) => {
            const from = rowOf(handoff.from_stack)
            const to = rowOf(handoff.to_stack)
            const col = orders.indexOf(handoff.from_stage)
            if (from < 0 || to < 0 || col < 0) return null
            const x1 = LANE_W + (col + 1) * COL_W - 10
            const y1 = rowMiddle(from)
            const x2 = LANE_W + (col + 1) * COL_W + 16
            const y2 = rowMiddle(to)
            const d = `M${x1} ${y1} C${x1 + 60} ${y1}, ${x2 - 60} ${y2}, ${x2} ${y2}`
            return (
              <span
                key={`${handoff.from_stack}-${handoff.to_stack}-${handoff.from_stage}`}
              >
                <span
                  aria-hidden="true"
                  className="st-particle"
                  style={{
                    offsetPath: `path('${d}')`,
                    backgroundColor: 'var(--st-lemon)',
                    boxShadow: '0 0 10px var(--st-lemon)',
                  }}
                />
                <span
                  className="absolute z-10 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap"
                  style={{
                    left: (x1 + x2) / 2,
                    top: (y1 + y2) / 2,
                    transform: 'translate(-50%, -50%)',
                    backgroundColor: 'var(--st-lemon)',
                    color: 'var(--st-tile-ink)',
                  }}
                >
                  HANDOFF {stackName(doc, handoff.from_stack).toUpperCase()} →{' '}
                  {stackName(doc, handoff.to_stack).toUpperCase()}
                </span>
              </span>
            )
          })}
        </div>
      </div>
      {unused.length > 0 && (
        <label className="mt-2 inline-flex items-center gap-2 text-xs">
          <span className="st-muted">Add a lane</span>
          <select
            value=""
            onChange={(event) =>
              event.target.value && addLane(event.target.value)
            }
            className="rounded-md border border-[var(--st-line)] bg-[var(--st-espresso)] px-2 py-1"
          >
            <option value="">Choose an AI</option>
            {unused.map((stack) => (
              <option key={stack.id} value={stack.id}>
                {stack.name} ({APP_LABELS[stack.app]})
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  )
}

export function SplitEditor({
  doc,
  council,
  items,
  preset,
  wide,
  now,
  onSave,
  onClose,
}: {
  doc: StacksDoc
  council: CouncilItem
  items: readonly LoadedItem[]
  preset?: Record<string, string>
  wide: boolean
  now: number
  onSave: (members: Record<string, string>) => Promise<boolean>
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Draft>(
    () => preset ?? initialDraft(doc, council),
  )
  const [form, setForm] = useState(!wide)
  const [extraLanes, setExtraLanes] = useState<string[]>([])
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const useForm = form || !wide
  const tone = useForm ? 'site' : 'map'

  const lanes = useMemo(() => {
    const placed = doc.placements[itemKey('council', council.id)]?.stacks ?? []
    const wanted = new Set([...Object.values(draft), ...placed, ...extraLanes])
    for (const stack of doc.stacks) {
      if (wanted.size >= 2) break
      wanted.add(stack.id)
    }
    return doc.stacks.filter(({ id }) => wanted.has(id)).map(({ id }) => id)
  }, [doc, council.id, draft, extraLanes])

  const texts = useMemo(
    () =>
      Object.fromEntries(
        items.map((item) => [itemKey(item.kind, item.id), item.text]),
      ),
    [items],
  )
  const placement = draftPlacement(doc, council, draft)
  const warnings = splitWarnings(council, placement, doc.stacks, texts)
  const checks = capabilityChecks(council, placement, doc.stacks, texts)
  const next = useMemo(() => {
    try {
      return setCouncilSplit(doc, council.id, draft, new Date())
    } catch {
      return doc
    }
  }, [doc, council.id, draft])

  // While a card is over a cell, preview what that drop would change.
  const preview = useMemo(() => {
    if (!dragging || !over) return []
    const lane = over.split('|')[0]
    if (draft[dragging] === lane) return []
    const hypothetical = { ...draft, [dragging]: lane }
    const existing = warnings.map(({ message }) => message)
    return splitWarnings(
      council,
      draftPlacement(doc, council, hypothetical),
      doc.stacks,
      texts,
    ).filter(({ message }) => !existing.includes(message))
  }, [dragging, over, draft, warnings, council, doc, texts])

  const stacksAfter = new Set(Object.values(draft)).size
  const orders = stageOrders(council)

  async function save() {
    setSaving(true)
    const ok = await onSave(draft)
    setSaving(false)
    if (ok) onClose()
  }

  const setMember = (key: string, stack: string) =>
    setDraft((current) => ({ ...current, [key]: stack }))

  return (
    <Dialog
      title={council.name}
      caption={`Council · ${council.version} · ${council.members.length} members in ${orders.length} ${orders.length === 1 ? 'stage' : 'stages'}`}
      onClose={onClose}
      tone={tone}
      size={useForm ? 'lg' : 'xl'}
      footer={
        <>
          <p
            className={cn(
              'mr-auto text-xs',
              tone === 'map' ? 'st-muted' : 'text-fg-muted',
            )}
          >
            Saving updates{' '}
            {stacksAfter === 2 ? 'both AIs' : 'each AI it runs on'}. The council
            itself doesn&apos;t change.
          </p>
          {wide && (
            <button
              type="button"
              onClick={() => setForm((value) => !value)}
              className={cn(
                'text-sm font-medium underline underline-offset-4',
                tone === 'map' ? 'st-muted' : 'text-fg-muted',
              )}
            >
              {useForm ? 'Use the lanes' : 'Use the form'}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className={
              tone === 'map'
                ? 'inline-flex h-11 items-center justify-center rounded-full border border-[var(--st-line)] px-6 text-sm font-semibold text-[var(--st-text)] transition hover:bg-[var(--st-line)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--st-lemon)]'
                : secondaryButtonClass
            }
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className={primaryButtonClass}
          >
            {saving ? 'Saving…' : 'Save split'}
          </button>
        </>
      }
    >
      <div className="flex flex-wrap gap-2 pb-4">
        {quickSets(doc, council, lanes).map((set) => (
          <button
            key={set.label}
            type="button"
            onClick={() => setDraft(set.draft)}
            className={cn(
              'rounded-full px-3 py-1.5 text-xs font-semibold transition',
              tone === 'map'
                ? 'st-chip normal-case tracking-normal'
                : 'bg-surface-2 text-fg hover:bg-page',
            )}
          >
            {set.label}
          </button>
        ))}
      </div>
      <div
        className={cn(
          'grid gap-6',
          useForm
            ? 'md:grid-cols-[minmax(0,1fr)_18rem]'
            : 'xl:grid-cols-[minmax(0,1fr)_20rem]',
        )}
      >
        {useForm ? (
          <FormBody
            doc={doc}
            council={council}
            draft={draft}
            setMember={setMember}
          />
        ) : (
          <LaneBody
            doc={doc}
            council={council}
            draft={draft}
            lanes={lanes}
            addLane={(stack) => setExtraLanes((list) => [...list, stack])}
            setMember={setMember}
            dragging={dragging}
            setDragging={setDragging}
            over={over}
            setOver={setOver}
            now={now}
          />
        )}
        <div className="space-y-5">
          <Checks
            warnings={warnings}
            checks={checks}
            preview={preview}
            tone={tone}
          />
          <Briefs doc={doc} next={next} council={council} tone={tone} />
        </div>
      </div>
    </Dialog>
  )
}
