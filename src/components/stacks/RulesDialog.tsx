/**
 * Routing rules: where new saves go. Top to bottom, first match wins, and
 * The bench is always last. Drag to reorder, or use the up and down buttons.
 */
import { ArrowDown, ArrowUp, GripVertical, X } from 'lucide-react'
import { useState } from 'react'
import { cn, primaryButtonClass } from '@/components/ui'
import {
  addRule,
  APP_LABELS,
  CAPABILITY_LABELS,
  MAX_RULES,
  moveRule,
  removeRule,
  ruleLabel,
  STACK_APPS,
  STACK_CAPABILITIES,
  stackById,
} from '@/lib/stacks'
import type {
  ItemKind,
  RuleWhen,
  StackApp,
  StackCapability,
  StacksDoc,
} from '@/types/stack'
import type { StackChange } from '@/services/stackStore'
import { chipClass, Dialog, StackTile } from './parts'
import type { LoadedItem } from './useStacks'

type WhenType = 'saved_from' | 'tag' | 'kind' | 'needs'

const RULE_TYPE = 'application/x-agentlemon-rule'

export function RulesDialog({
  doc,
  items,
  apply,
  onClose,
}: {
  doc: StacksDoc
  items: readonly LoadedItem[]
  apply: (change: StackChange, done?: string) => Promise<boolean>
  onClose: () => void
}) {
  const [type, setType] = useState<WhenType>('tag')
  const tags = [...new Set(items.flatMap(({ tags }) => tags))].sort()
  const [value, setValue] = useState<string>(tags[0] ?? '')
  const [to, setTo] = useState(doc.stacks[0]?.id ?? '')
  const [dragging, setDragging] = useState<string | null>(null)

  const options: Record<WhenType, { value: string; label: string }[]> = {
    saved_from: STACK_APPS.filter((app) => app !== 'other').map((app) => ({
      value: app,
      label: APP_LABELS[app],
    })),
    tag: tags.map((tag) => ({ value: tag, label: tag })),
    kind: [
      { value: 'skill', label: 'Skill' },
      { value: 'agent', label: 'Agent' },
      { value: 'council', label: 'Council' },
    ],
    needs: STACK_CAPABILITIES.map((capability) => ({
      value: capability,
      label: CAPABILITY_LABELS[capability],
    })),
  }

  function changeType(next: WhenType) {
    setType(next)
    setValue(options[next][0]?.value ?? '')
  }

  function when(): RuleWhen | null {
    if (!value) return null
    if (type === 'saved_from') return { saved_from: value as StackApp }
    if (type === 'tag') return { tag: value }
    if (type === 'kind') return { kind: value as ItemKind }
    return { needs: value as StackCapability }
  }

  const full = doc.rules.length >= MAX_RULES

  return (
    <Dialog
      title="Routing rules"
      caption="Where new saves go. Top to bottom, the first rule that matches wins. A hand move always beats a rule."
      onClose={onClose}
      size="md"
    >
      <ol className="space-y-2">
        {doc.rules.map((rule, index) => {
          const stack = stackById(doc, rule.to)
          return (
            <li
              key={rule.id}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(RULE_TYPE, rule.id)
                event.dataTransfer.effectAllowed = 'move'
                setDragging(rule.id)
              }}
              onDragEnd={() => setDragging(null)}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes(RULE_TYPE))
                  event.preventDefault()
              }}
              onDrop={(event) => {
                const id = event.dataTransfer.getData(RULE_TYPE)
                setDragging(null)
                if (!id || id === rule.id) return
                event.preventDefault()
                void apply(
                  (base) => moveRule(base, id, index, new Date(), false),
                  `Moved the rule to position ${index + 1}`,
                )
              }}
              className={cn(
                'flex items-center gap-2 rounded-2xl bg-page px-3 py-2',
                dragging === rule.id && 'opacity-40',
              )}
            >
              <GripVertical
                aria-hidden="true"
                className="size-4 shrink-0 cursor-grab text-fg-muted"
              />
              <span className="w-5 text-sm font-semibold tabular-nums text-fg-muted">
                {index + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-sm">
                <span className={chipClass}>{ruleLabel(rule.when)}</span>
                <span aria-hidden="true" className="text-fg-muted">
                  →
                </span>
                <span className="sr-only">goes to</span>
                <span className={chipClass}>
                  {stack && (
                    <StackTile
                      stack={stack}
                      size="sm"
                      className="size-4 text-[8px]"
                    />
                  )}
                  {stack?.name ?? rule.to}
                </span>
              </span>
              <button
                type="button"
                disabled={index === 0}
                aria-label={`Move rule ${index + 1} up`}
                onClick={() =>
                  apply(
                    (base) => moveRule(base, rule.id, -1, new Date()),
                    `Moved rule ${index + 1} up`,
                  )
                }
                className="grid size-8 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg disabled:opacity-30"
              >
                <ArrowUp className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={index === doc.rules.length - 1}
                aria-label={`Move rule ${index + 1} down`}
                onClick={() =>
                  apply(
                    (base) => moveRule(base, rule.id, 1, new Date()),
                    `Moved rule ${index + 1} down`,
                  )
                }
                className="grid size-8 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg disabled:opacity-30"
              >
                <ArrowDown className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={`Remove rule ${index + 1}: ${ruleLabel(rule.when)}`}
                onClick={() =>
                  apply(
                    (base) => removeRule(base, rule.id, new Date()),
                    'Removed the rule',
                  )
                }
                className="grid size-8 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </li>
          )
        })}
        <li className="flex items-center gap-2 rounded-2xl border border-dashed border-line px-3 py-2 text-sm">
          <span className="size-4 shrink-0" />
          <span className="w-5 text-sm font-semibold tabular-nums text-fg-muted">
            {doc.rules.length + 1}
          </span>
          <span className={chipClass}>Anything else</span>
          <span aria-hidden="true" className="text-fg-muted">
            →
          </span>
          <span className={chipClass}>Not in an AI yet</span>
          <span className="ml-auto text-xs text-fg-muted">Always last</span>
        </li>
      </ol>

      <form
        className="mt-6 rounded-2xl bg-page p-4"
        onSubmit={(event) => {
          event.preventDefault()
          const rule = when()
          if (!rule || !to) return
          void apply(
            (base) => addRule(base, rule, to, new Date()),
            `Added the rule ${ruleLabel(rule)}`,
          )
        }}
      >
        <p className="text-sm font-semibold text-fg">Add a rule</p>
        {full ? (
          <p className="mt-1 text-sm text-fg-muted">
            You have {MAX_RULES} rules, the most there can be.
          </p>
        ) : (
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <label className="text-xs text-fg-muted">
              When
              <select
                value={type}
                onChange={(event) => changeType(event.target.value as WhenType)}
                className="mt-1 block h-10 rounded-lg border border-line bg-surface px-2 text-sm text-fg"
              >
                <option value="saved_from">Saved from</option>
                <option value="tag">Tagged</option>
                <option value="kind">Kind is</option>
                <option value="needs">Needs to</option>
              </select>
            </label>
            <label className="text-xs text-fg-muted">
              Value
              <select
                value={value}
                onChange={(event) => setValue(event.target.value)}
                className="mt-1 block h-10 max-w-44 rounded-lg border border-line bg-surface px-2 text-sm text-fg"
              >
                {options[type].length === 0 && (
                  <option value="">No tags yet</option>
                )}
                {options[type].map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-fg-muted">
              Stack
              <select
                value={to}
                onChange={(event) => setTo(event.target.value)}
                className="mt-1 block h-10 rounded-lg border border-line bg-surface px-2 text-sm text-fg"
              >
                {doc.stacks.map((stack) => (
                  <option key={stack.id} value={stack.id}>
                    {stack.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              disabled={!value || !to}
              className={cn(primaryButtonClass, 'h-10')}
            >
              Add
            </button>
          </div>
        )}
      </form>
    </Dialog>
  )
}
