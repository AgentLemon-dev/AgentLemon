import { Pin } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  addPin,
  removePin,
  type PinKey,
  type PinKind,
  type StackPinsDoc,
} from '@/lib/stackPins'
import { copyItem, itemKey } from '@/lib/stacks'
import type { AgentManifest } from '@/types/agent'
import type { SkillManifest } from '@/types/skill'
import { Link } from '@/router/Router'
import type { Stack } from '@/types/stack'
import { smallButton, textLink } from '../studio/parts'

/**
 * Other people's public items pinned in the user's stacks (README section 4,
 * 2026-12-11). Each is a link at the version the user chose, with credit to
 * the author. Shown on the board and phone views, and per stack on its
 * settings page. Loads its own owner-only document; renders nothing until the
 * user has pinned something.
 */
export interface PinsState {
  doc: StackPinsDoc | null
  error: string
  remove: (key: PinKey, from: string, keep?: boolean) => Promise<void>
  /** Let one more AI use a bookmark that is already in the list. */
  addTo: (key: PinKey, to: string) => Promise<void>
  makeCopy: (key: PinKey, from: string) => Promise<void>
}

/** The user's pins: loaded once, and shared by every view that shows them. */
export function usePinsDoc(): PinsState {
  const [doc, setDoc] = useState<StackPinsDoc | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const { stackPinStore } = await import('@/services/stackStore')
        const loaded = await (await stackPinStore()).load()
        if (active) setDoc(loaded)
      } catch {
        // Pins are an extra; the page works without them.
      }
    })()
    return () => {
      active = false
    }
  }, [])

  async function remove(key: PinKey, from: string, keep = false) {
    setError('')
    try {
      const { stackPinStore } = await import('@/services/stackStore')
      setDoc(
        await (
          await stackPinStore()
        ).change((current) => removePin(current, key, from, new Date(), keep)),
      )
    } catch {
      setError('Could not remove that bookmark from the AI. Try again.')
    }
  }
  async function addTo(key: PinKey, to: string) {
    setError('')
    try {
      const { stackPinStore } = await import('@/services/stackStore')
      setDoc(
        await (
          await stackPinStore()
        ).change((current) => {
          const pin = current.pins[key]
          if (!pin) return current
          const [kind, ...rest] = key.split(':')
          return addPin(
            current,
            {
              kind: kind as PinKind,
              id: rest.join(':'),
              version: pin.version,
              name: pin.name,
              author: pin.author,
            },
            to,
            new Date(),
          )
        }),
      )
    } catch {
      setError('Could not add that bookmark to the AI. Try again.')
    }
  }
  /**
   * Edit a pinned item: it becomes your own private copy on this stack and
   * the pin goes away. Same copy Save makes (new id, private, you as author).
   */
  async function makeCopy(key: PinKey, from: string) {
    setError('')
    try {
      const pin = doc?.pins[key]
      if (!pin) return
      const [kind, ...rest] = key.split(':')
      const id = rest.join(':')
      const { loadPublicManifest, copyId } =
        await import('@/components/detail/ItemSaveActions')
      const { skillRepository } = await import('@/lib/skillRepository')
      const manifest =
        kind === 'skill'
          ? await skillRepository.getSkillVersion(id, pin.version)
          : await loadPublicManifest('agent', id)
      const copyOf = copyId(manifest.id)
      if (kind === 'agent') {
        const { createAgent } = await import('@/services/agents')
        await createAgent({
          ...(manifest as AgentManifest),
          id: copyOf,
          visibility: 'private',
        })
      } else {
        const { createSkill } = await import('@/services/skills')
        await createSkill({
          ...(manifest as SkillManifest),
          id: copyOf,
          visibility: 'private',
        })
      }
      const { stackStore, stackPinStore } =
        await import('@/services/stackStore')
      await (
        await stackStore()
      ).change((current) =>
        copyItem(current, itemKey(kind as PinKind, copyOf), from, new Date()),
      )
      setDoc(
        await (
          await stackPinStore()
        ).change((current) => removePin(current, key, from, new Date())),
      )
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Could not make your own copy.',
      )
    }
  }
  return { doc, error, remove, addTo, makeCopy }
}

export function PinnedItems({
  stacks,
  stackId,
  pins: { doc, error, remove, makeCopy },
}: {
  stacks: readonly Stack[]
  /** Only the pins on this stack. Leave out to show them all. */
  stackId?: string
  pins: PinsState
}) {
  const rows = Object.entries(doc?.pins ?? {})
    .map(([key, pin]) => ({ key: key as PinKey, pin }))
    .filter(({ pin }) => !stackId || pin.stacks.includes(stackId))
    .sort((a, b) => a.pin.name.localeCompare(b.pin.name))
  if (rows.length === 0 && !error) return null

  const nameOf = (id: string) => stacks.find((s) => s.id === id)?.name ?? id

  return (
    <section
      id="pinned"
      aria-labelledby="pinned-heading"
      className="rounded-3xl bg-surface p-5"
    >
      <h2
        id="pinned-heading"
        className="flex items-center gap-2 text-base font-semibold text-fg"
      >
        <Pin className="size-4" aria-hidden="true" />
        Bookmarks your AIs use
      </h2>
      <p className="mt-1 text-sm text-fg-muted">
        Public items you bookmarked and let an AI use, each at the version you
        chose. They stay links to the original, credited to the author. To add
        one, press Bookmark on its page.
      </p>
      <ul className="mt-3 divide-y divide-line">
        {rows.map(({ key, pin }) => {
          const [kind, ...rest] = key.split(':')
          const id = rest.join(':')
          return (
            <li
              key={key}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
            >
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
                {kind}
              </span>
              <Link
                to={kind === 'skill' ? `/skills/${id}` : `/agents?agent=${id}`}
                className={`${textLink} font-medium [overflow-wrap:anywhere]`}
              >
                {pin.name}
              </Link>
              <span className="font-mono text-xs text-fg-muted">
                v{pin.version}
              </span>
              <span className="text-sm text-fg-muted">by {pin.author}</span>
              {!stackId && (
                <span className="text-sm text-fg-muted">
                  on {pin.stacks.map(nameOf).join(', ')}
                </span>
              )}
              <span className="ml-auto flex gap-2">
                {stackId && (
                  <button
                    type="button"
                    className={smallButton}
                    onClick={() => void makeCopy(key, stackId)}
                    title="Edit it: you get your own private copy on this stack, and the pin goes away"
                  >
                    Make my own copy
                  </button>
                )}
                {(stackId ? [stackId] : pin.stacks).map((from) => (
                  <button
                    key={from}
                    type="button"
                    className={smallButton}
                    onClick={() => void remove(key, from)}
                    aria-label={`Stop using ${pin.name} in ${nameOf(from)}`}
                  >
                    {stackId ? 'Remove' : `Stop using in ${nameOf(from)}`}
                  </button>
                ))}
              </span>
            </li>
          )
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {error}
        </p>
      )}
    </section>
  )
}
