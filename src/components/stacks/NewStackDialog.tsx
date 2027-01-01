/** New stack: pick an app, name it, choose what it starts with. */
import { useId, useState } from 'react'
import { cn, primaryButtonClass, secondaryButtonClass } from '@/components/ui'
import {
  APP_DEFAULTS,
  APP_LABELS,
  isDetectable,
  MAX_STACKS,
  STACK_APPS,
  STACK_NAME_MAX,
  type StackStart,
} from '@/lib/stacks'
import type { Stack, StackApp, StacksDoc } from '@/types/stack'
import { Dialog, StackTile, undetectableNote } from './parts'
import type { LoadedItem } from './useStacks'

export function NewStackDialog({
  doc,
  items,
  onCreate,
  onClose,
}: {
  doc: StacksDoc
  items: readonly LoadedItem[]
  onCreate: (
    input: Omit<Stack, 'id' | 'last_read_at'>,
    start: StackStart,
  ) => Promise<boolean>
  onClose: () => void
}) {
  const taken = new Set(doc.stacks.map(({ app }) => app))
  const firstFree = STACK_APPS.find((app) => !taken.has(app)) ?? 'other'
  const [app, setApp] = useState<StackApp>(firstFree)
  const [name, setName] = useState(APP_LABELS[firstFree])
  const [named, setNamed] = useState(false)
  const [mode, setMode] = useState<StackStart['mode']>('empty')
  const [from, setFrom] = useState(doc.stacks[0]?.id ?? '')
  const tags = [...new Set(items.flatMap(({ tags }) => tags))].sort()
  const [tag, setTag] = useState(tags[0] ?? '')
  const [saving, setSaving] = useState(false)
  const nameId = useId()
  const full = doc.stacks.length >= MAX_STACKS
  const note = undetectableNote({ app })

  function pick(next: StackApp) {
    setApp(next)
    if (!named) setName(APP_LABELS[next])
  }

  async function create() {
    const start: StackStart =
      mode === 'copy'
        ? { mode, from }
        : mode === 'tag'
          ? { mode, tag }
          : { mode: 'empty' }
    setSaving(true)
    const ok = await onCreate(
      {
        name: name.trim(),
        app,
        color: APP_DEFAULTS[app].color,
        capabilities: [...APP_DEFAULTS[app].capabilities],
      },
      start,
    )
    setSaving(false)
    if (ok) onClose()
  }

  const valid =
    !full &&
    name.trim().length > 0 &&
    (mode !== 'copy' || !!from) &&
    (mode !== 'tag' || !!tag)

  return (
    <Dialog
      title="Add AI"
      caption="Choose an AI and decide which items it should run."
      onClose={onClose}
      size="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={create}
            disabled={!valid || saving}
            className={primaryButtonClass}
          >
            {saving ? 'Adding…' : 'Add AI'}
          </button>
        </>
      }
    >
      {full && (
        <p className="mb-4 rounded-xl bg-surface-2 px-4 py-3 text-sm text-fg">
          You have {MAX_STACKS} AIs, the most there can be. Delete one to add
          another.
        </p>
      )}
      <fieldset>
        <legend className="text-sm font-semibold text-fg">AI app</legend>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {STACK_APPS.map((option) => {
            const selected = option === app
            return (
              <label
                key={option}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 rounded-2xl border-2 p-3 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-fg',
                  selected ? 'border-fg bg-page' : 'border-line hover:bg-page',
                )}
              >
                <input
                  type="radio"
                  name="new-stack-app"
                  value={option}
                  checked={selected}
                  onChange={() => pick(option)}
                  className="sr-only"
                />
                <StackTile
                  stack={{
                    name: APP_LABELS[option],
                    color: APP_DEFAULTS[option].color,
                  }}
                  size="sm"
                />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-fg">
                    {APP_LABELS[option]}
                  </span>
                  {taken.has(option) && (
                    <span className="block text-xs text-fg-muted">
                      Already added
                    </span>
                  )}
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>
      {note && <p className="mt-3 text-sm text-fg-muted">{note}</p>}
      {!isDetectable(app) && app !== 'other' && (
        <p className="mt-1 text-xs text-fg-muted">
          Ask {APP_LABELS[app]} for get_my_stack once it is connected, or paste
          its brief from this AI’s settings.
        </p>
      )}

      <label
        htmlFor={nameId}
        className="mt-5 block text-sm font-semibold text-fg"
      >
        Name
      </label>
      <input
        id={nameId}
        data-autofocus
        value={name}
        maxLength={STACK_NAME_MAX}
        onChange={(event) => {
          setName(event.target.value)
          setNamed(true)
        }}
        className="mt-1.5 h-11 w-full rounded-xl border border-line bg-page px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent-fg"
      />

      <fieldset className="mt-5">
        <legend className="text-sm font-semibold text-fg">Start with</legend>
        <div className="mt-2 space-y-2 text-sm text-fg">
          <label className="flex items-center gap-2.5">
            <input
              type="radio"
              name="new-stack-start"
              checked={mode === 'empty'}
              onChange={() => setMode('empty')}
              className="size-4 accent-[var(--lm-accent)]"
            />
            Empty
          </label>
          <label className="flex flex-wrap items-center gap-2.5">
            <input
              type="radio"
              name="new-stack-start"
              checked={mode === 'copy'}
              disabled={!doc.stacks.length}
              onChange={() => setMode('copy')}
              className="size-4 accent-[var(--lm-accent)]"
            />
            Copy another AI
            {mode === 'copy' && (
              <select
                aria-label="AI to copy"
                value={from}
                onChange={(event) => setFrom(event.target.value)}
                className="h-9 rounded-lg border border-line bg-page px-2 text-sm"
              >
                {doc.stacks.map((stack) => (
                  <option key={stack.id} value={stack.id}>
                    {stack.name}
                  </option>
                ))}
              </select>
            )}
          </label>
          <label className="flex flex-wrap items-center gap-2.5">
            <input
              type="radio"
              name="new-stack-start"
              checked={mode === 'tag'}
              disabled={!tags.length}
              onChange={() => setMode('tag')}
              className="size-4 accent-[var(--lm-accent)]"
            />
            Take everything tagged
            {mode === 'tag' && (
              <select
                aria-label="Tag"
                value={tag}
                onChange={(event) => setTag(event.target.value)}
                className="h-9 rounded-lg border border-line bg-page px-2 text-sm"
              >
                {tags.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            )}
          </label>
        </div>
      </fieldset>
    </Dialog>
  )
}
