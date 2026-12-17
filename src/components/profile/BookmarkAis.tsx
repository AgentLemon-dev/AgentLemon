import { useEffect, useState } from 'react'
import { loadCatalog } from '@/lib/publicCatalog'
import { addPin, pinKey, removePin, type PinKind } from '@/lib/stackPins'
import type { Stack } from '@/types/stack'

/**
 * "Let your AIs use it" for a bookmarked agent or skill. The choice is kept in
 * the private stack_pins document (README section 4, 2026-12-17): no new
 * stored field. Shows nothing until the person has set up stacks.
 */
export function BookmarkAis({
  kind,
  id,
  onClose,
}: {
  kind: PinKind
  id: string
  onClose: () => void
}) {
  const [stacks, setStacks] = useState<Stack[] | null>(null)
  const [on, setOn] = useState<string[]>([])
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const { stackStore, stackPinStore } =
          await import('@/services/stackStore')
        const [{ doc }, pins] = await Promise.all([
          (await stackStore()).load(),
          (await stackPinStore()).load(),
        ])
        if (!live) return
        setOn(pins.pins[pinKey(kind, id)]?.stacks ?? [])
        setStacks(doc?.stacks ?? [])
      } catch {
        if (live) setStacks([])
      }
    })()
    return () => {
      live = false
    }
  }, [kind, id])

  async function toggle(stack: Stack) {
    setError('')
    const key = pinKey(kind, id)
    const wasOn = on.includes(stack.id)
    try {
      const { stackPinStore } = await import('@/services/stackStore')
      const store = await stackPinStore()
      if (wasOn) {
        const next = await store.change((current) =>
          removePin(current, key, stack.id, new Date()),
        )
        setOn(next.pins[key]?.stacks ?? [])
        return
      }
      const entry = (await loadCatalog()).get(key)
      if (!entry) throw new Error('This item is no longer public.')
      const next = await store.change((current) =>
        addPin(current, { kind, id, ...entry }, stack.id, new Date()),
      )
      setOn(next.pins[key]?.stacks ?? [])
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not change that.',
      )
    }
  }

  if (!stacks || stacks.length === 0) return null
  return (
    <div
      role="group"
      aria-label="Let your AIs use this bookmark"
      className="absolute top-full right-0 z-30 mt-2 w-64 border border-border bg-surface p-3 text-left shadow-lift"
    >
      <p className="text-sm font-semibold text-fg">Let your AIs use it?</p>
      <p className="mt-0.5 text-xs text-fg-muted">
        Tick an AI and it can use this. It stays a link, credited to its author.
      </p>
      <ul className="mt-2 space-y-1">
        {stacks.map((stack) => (
          <li key={stack.id}>
            <label className="flex min-h-9 items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={on.includes(stack.id)}
                onChange={() => void toggle(stack)}
                className="size-4"
              />
              {stack.name}
            </label>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-1 text-xs text-danger-text">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={onClose}
        className="mt-2 text-sm font-semibold text-fg underline underline-offset-4"
      >
        Done
      </button>
    </div>
  )
}
