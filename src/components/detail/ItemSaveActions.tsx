import {
  ScriptNotice,
  useSkillHasScripts,
} from '@/components/skills/ScriptNotice'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Download } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { BookmarkButton } from '@/components/profile/BookmarkButton'
import { textLink } from '@/components/studio/parts'
import { agentRepository } from '@/lib/agentRepository'
import { addPin } from '@/lib/stackPins'
import { appLabel } from '@/lib/stacks'
import { skillRepository } from '@/lib/skillRepository'
import { Link } from '@/router/Router'
import type { AgentManifest } from '@/types/agent'
import type { SkillManifest } from '@/types/skill'
import type { StacksDoc } from '@/types/stack'
import { cn, primaryButtonClass } from '../ui'

type Manifest = AgentManifest | SkillManifest

export const copyId = (id: string) =>
  id.slice(0, 1400).replace(/-+$/, '') +
  '-copy-' +
  crypto.randomUUID().slice(0, 8)

/** The public manifest of an agent or skill, for places that only know its id. */
export async function loadPublicManifest(
  kind: 'agent' | 'skill',
  id: string,
): Promise<Manifest> {
  if (kind === 'agent') {
    const agent = await agentRepository.getAgent(id)
    if (!agent) throw new Error('This agent is no longer public.')
    return agent
  }
  const { skills } = await skillRepository.listSkills()
  const entry = skills.find((skill) => skill.id === id)
  if (!entry) throw new Error('This skill is no longer public.')
  return skillRepository.getSkillVersion(id, entry.version)
}

const base =
  'inline-flex items-center justify-center gap-2 rounded-full bg-surface-2 font-semibold text-fg transition duration-200 hover:-translate-y-0.5 hover:shadow-lift disabled:cursor-not-allowed disabled:opacity-50'

/** Saving before choosing a username makes one up (README section 4, 2026-12-16). */
async function withProfile<T>(
  user: { email: string; displayName: string; avatarUrl: string | null },
  work: () => Promise<T>,
): Promise<{ result: T; madeHandle: string | null }> {
  try {
    return { result: await work(), madeHandle: null }
  } catch (caught) {
    if (!(
      caught instanceof Error && caught.message === 'Create your profile first'
    ))
      throw caught
    const { ensureProfile } = await import('@/services/profiles')
    const handle = await ensureProfile({
      email: user.email,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    })
    return { result: await work(), madeHandle: handle }
  }
}

/**
 * Save for a public agent or skill (README section 4, 2026-12-16): one Save
 * button whose menu saves a private copy to My items and, for each stack the
 * person ticks, pins this public version there with credit to its author.
 * Ticking both Claude and ChatGPT puts it on both. Beside it sit the item's
 * Install button (passed in, shown first as the one primary action) and a
 * Bookmark icon. Firestore code loads only when the menu opens.
 */
export function ItemSaveActions({
  kind,
  load,
  ready = true,
  compact = false,
  id,
  install,
}: {
  /** The public item's id. Shows a Bookmark icon for the Bookmarks tab. */
  id?: string
  kind: 'agent' | 'skill'
  /** Resolves to the full manifest. Called when Save is confirmed. */
  load: () => Promise<Manifest>
  /** False while a skill's files are still loading. */
  ready?: boolean
  compact?: boolean
  /** The primary Install button, placed first in the row. */
  install?: ReactNode
}) {
  const { user, openSignIn } = useAuth()
  const [copy, setCopy] = useState<string | null>(null)
  const [pinnedTo, setPinnedTo] = useState<string[]>([])
  const [madeHandle, setMadeHandle] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [stacks, setStacks] = useState<StacksDoc | 'none' | null>(null)
  const [ticked, setTicked] = useState<string[]>([])
  const menuRef = useRef<HTMLDivElement>(null)

  const scripts = useSkillHasScripts(kind === 'skill' ? id : undefined)
  const size = compact ? 'h-9 px-3 text-xs' : 'h-11 px-6 text-sm'
  const noun = kind === 'agent' ? 'agent' : 'skill'

  useEffect(() => {
    if (!open) return
    function away(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  function allowed() {
    if (!user) {
      openSignIn({ reason: `Sign in to save this ${noun} to My items.` })
      return false
    }
    if (!user.emailVerified) {
      setError(
        `Confirm your email address before saving a ${noun}. Settings can send the link again.`,
      )
      return false
    }
    return true
  }

  async function makeCopy(manifest: Manifest): Promise<string> {
    const newId = copyId(manifest.id)
    if (kind === 'agent') {
      const { createAgent } = await import('@/services/agents')
      await createAgent({
        ...(manifest as AgentManifest),
        id: newId,
        visibility: 'private',
      })
    } else {
      const { createSkill } = await import('@/services/skills')
      await createSkill({
        ...(manifest as SkillManifest),
        id: newId,
        visibility: 'private',
      })
    }
    return newId
  }

  async function openMenu() {
    if (open) {
      setOpen(false)
      return
    }
    if (!allowed()) return
    setError('')
    setOpen(true)
    if (stacks) return
    try {
      const { stackStore } = await import('@/services/stackStore')
      const { doc } = await (await stackStore()).load()
      setStacks(doc && doc.stacks.length ? doc : 'none')
    } catch {
      setStacks('none')
    }
  }

  function toggle(stackId: string) {
    setTicked((current) =>
      current.includes(stackId)
        ? current.filter((entry) => entry !== stackId)
        : [...current, stackId],
    )
  }

  async function confirm() {
    if (!user) return
    setOpen(false)
    setBusy(true)
    setError('')
    try {
      const manifest = await load()
      if (!copy) {
        const { result, madeHandle: made } = await withProfile(user, () =>
          makeCopy(manifest),
        )
        setCopy(result)
        if (made) setMadeHandle(made)
      }
      const doc = stacks && stacks !== 'none' ? stacks : null
      const chosen = doc
        ? doc.stacks.filter((stack) => ticked.includes(stack.id))
        : []
      if (chosen.length) {
        const { stackPinStore } = await import('@/services/stackStore')
        await (
          await stackPinStore()
        ).change((current) =>
          chosen.reduce(
            (pins, stack) =>
              addPin(
                pins,
                {
                  kind,
                  id: manifest.id,
                  version: manifest.version,
                  name: manifest.name,
                  author: manifest.author.name,
                },
                stack.id,
                new Date(),
              ),
            current,
          ),
        )
        setPinnedTo(chosen.map((stack) => stack.name))
      }
      setTicked([])
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : `Could not save this ${noun}.`,
      )
    } finally {
      setBusy(false)
    }
  }

  const done = !!copy
  const stackList = stacks && stacks !== 'none' ? stacks.stacks : []
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-start gap-2">
        {install}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            className={cn(base, size)}
            disabled={busy || done || !ready}
            aria-haspopup="true"
            aria-expanded={open}
            onClick={() => void openMenu()}
          >
            {done ? (
              <Check className="size-4" aria-hidden="true" />
            ) : (
              <Download className="size-4" aria-hidden="true" />
            )}
            {done ? 'Saved' : busy ? 'Saving…' : 'Save'}
            {!done && !busy && (
              <ChevronDown className="size-4" aria-hidden="true" />
            )}
          </button>
          {open && (
            <div
              role="group"
              aria-label={`Save this ${noun}`}
              className="fixed inset-x-4 bottom-4 z-40 border border-line bg-surface text-sm shadow-lift sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:mt-2 sm:w-[22rem]"
            >
              <p className="px-4 pb-1 pt-3 text-xs uppercase tracking-wide text-fg-muted">
                Save a private copy, then load it in
              </p>
              {stacks === null ? (
                <p className="px-4 py-3 text-fg-muted" role="status">
                  Loading your stacks…
                </p>
              ) : stackList.length === 0 ? (
                <p className="px-4 py-3 text-fg-muted">
                  No stacks yet.{' '}
                  <Link to="/stacks" className={textLink}>
                    Set up stacks
                  </Link>{' '}
                  to load it in an AI. It still goes to My items.
                </p>
              ) : (
                <ul>
                  {stackList.map((stack) => {
                    const on = ticked.includes(stack.id)
                    return (
                      <li key={stack.id}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 hover:bg-surface-2">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => toggle(stack.id)}
                            className="size-5 shrink-0 accent-fg"
                          />
                          <span className="min-w-0">
                            <span className="block font-semibold [overflow-wrap:anywhere]">
                              {stack.name}
                            </span>
                            <span className="block text-xs text-fg-muted">
                              {appLabel(stack.app)}
                            </span>
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              )}
              <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
                <span className="text-xs text-fg-muted">
                  {ticked.length
                    ? 'Tap again to untick.'
                    : 'None ticked: just My items.'}
                </span>
                <button
                  type="button"
                  className={cn(primaryButtonClass, 'h-10 shrink-0 px-4')}
                  onClick={() => void confirm()}
                >
                  {ticked.length === 0
                    ? 'Save'
                    : `Save to ${ticked.length} ${ticked.length === 1 ? 'stack' : 'stacks'}`}
                </button>
              </div>
            </div>
          )}
        </div>
        {id && <BookmarkButton kind={kind} id={id} compact={compact} />}
      </div>
      {scripts && <ScriptNotice compact={compact} />}
      {(copy || pinnedTo.length > 0) && (
        <p role="status" className="text-xs text-fg-muted">
          {[
            copy && 'A private copy is in My items.',
            pinnedTo.length > 0 &&
              `Pinned at this version on your ${pinnedTo.join(' and ')} ${pinnedTo.length === 1 ? 'stack' : 'stacks'}. It changes only if you choose to update.`,
          ]
            .filter(Boolean)
            .join(' ')}
          {madeHandle && (
            <>
              {' '}
              You are{' '}
              <span className="font-semibold text-fg">@{madeHandle}</span> for
              now,{' '}
              <Link to="/settings" className={textLink}>
                change it in Settings
              </Link>
              .
            </>
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger-text">
          {error}
        </p>
      )}
    </div>
  )
}
