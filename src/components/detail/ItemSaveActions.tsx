import {
  ScriptNotice,
  useSkillHasScripts,
} from '@/components/skills/ScriptNotice'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Copy } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { BookmarkButton } from '@/components/profile/BookmarkButton'
import { textLink } from '@/components/studio/parts'
import { agentRepository } from '@/lib/agentRepository'
import { appLabel, copyItem } from '@/lib/stacks'
import { skillRepository } from '@/lib/skillRepository'
import { Link } from '@/router/Router'
import type { AgentManifest } from '@/types/agent'
import type { SkillManifest } from '@/types/skill'
import type { ItemKey, StacksDoc } from '@/types/stack'
import {
  UNSORTED,
  addCategory,
  categoryNameProblem,
  moveToCategory,
  workItemKey,
  type WorkCategoriesDoc,
} from '@/lib/workCategories'
import { HoverExplainer, InfoExplainer, explainers } from './SaveExplainer'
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
 * Make my version, for a public agent or skill (README section 4, 2026-12-16
 * and 2026-12-17). The menu asks two things: which work category the copy goes
 * in, and which AIs load it. Confirming makes a private copy in My items and
 * places that copy there. Nothing is pinned: a copy never follows the author.
 * To follow the author's updates, people use Bookmark instead. Beside it sit
 * the item's Install button (passed in, shown first as the one primary
 * action) and the Bookmark icon. Firestore code loads only when the menu opens.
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
  /** Resolves to the full manifest. Called when the menu is confirmed. */
  load: () => Promise<Manifest>
  /** False while a skill's files are still loading. */
  ready?: boolean
  compact?: boolean
  /** The primary Install button, placed first in the row. */
  install?: ReactNode
}) {
  const { user, openSignIn } = useAuth()
  const [copy, setCopy] = useState<string | null>(null)
  const [placed, setPlaced] = useState<{
    category: string | null
    stacks: string[]
  } | null>(null)
  const [madeHandle, setMadeHandle] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [stacks, setStacks] = useState<StacksDoc | 'none' | null>(null)
  const [categories, setCategories] = useState<
    WorkCategoriesDoc | 'none' | null
  >(null)
  const [ticked, setTicked] = useState<string[]>([])
  const [category, setCategory] = useState<string>(UNSORTED)
  const [newName, setNewName] = useState('')
  const menuRef = useRef<HTMLDivElement>(null)

  const scripts = useSkillHasScripts(kind === 'skill' ? id : undefined)
  const size = compact ? 'h-9 px-3 text-xs' : 'h-11 px-4 text-sm sm:px-6'
  const noun = kind === 'agent' ? 'agent' : 'skill'
  const text = explainers(kind)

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
      openSignIn({
        reason: `Sign in to make your own version of this ${noun}.`,
      })
      return false
    }
    if (!user.emailVerified) {
      setError(
        `Confirm your email address before making your own version of a ${noun}. Settings can send the link again.`,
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
    if (stacks && categories) return
    const { stackStore, workCategoryStore } =
      await import('@/services/stackStore')
    await Promise.all([
      stacks
        ? null
        : (async () => {
            try {
              const { doc } = await (await stackStore()).load()
              setStacks(doc && doc.stacks.length ? doc : 'none')
            } catch {
              setStacks('none')
            }
          })(),
      categories
        ? null
        : (async () => {
            try {
              setCategories(await (await workCategoryStore()).load())
            } catch {
              setCategories('none')
            }
          })(),
    ])
  }

  function toggle(stackId: string) {
    setTicked((current) =>
      current.includes(stackId)
        ? current.filter((entry) => entry !== stackId)
        : [...current, stackId],
    )
  }

  const NEW = 'new'
  const categoryDoc = categories && categories !== 'none' ? categories : null
  const newProblem =
    category === NEW && categoryDoc
      ? categoryNameProblem(categoryDoc, newName)
      : null
  const problemText: Record<string, string> = {
    blank: 'Type a name for the new category.',
    too_long: 'Keep the name to 36 characters.',
    reserved: '"No category" is taken. Pick another name.',
    duplicate: 'You already have a category with that name.',
  }

  async function confirm() {
    if (!user || newProblem) return
    setOpen(false)
    setBusy(true)
    setError('')
    let madeId = copy
    try {
      const manifest = await load()
      if (!madeId) {
        const { result, madeHandle: made } = await withProfile(user, () =>
          makeCopy(manifest),
        )
        madeId = result
        setCopy(result)
        if (made) setMadeHandle(made)
      }
      const doc = stacks && stacks !== 'none' ? stacks : null
      const chosen = doc
        ? doc.stacks.filter((stack) => ticked.includes(stack.id))
        : []
      const key = `${kind}:${madeId}` as ItemKey
      const now = new Date()
      const { stackStore, workCategoryStore } =
        await import('@/services/stackStore')
      let categoryName: string | null = null
      if (category !== UNSORTED && categoryDoc) {
        const saved = await (
          await workCategoryStore()
        ).change((current) => {
          let next = current
          let target = category
          if (category === NEW) {
            next = addCategory(current, newName, now)
            target = next.categories[next.categories.length - 1].id
          }
          return moveToCategory(next, workItemKey(kind, madeId!), target, now)
        })
        const target = saved.by_item[workItemKey(kind, madeId)]
        categoryName =
          saved.categories.find((entry) => entry.id === target)?.name ?? null
        setCategories(saved)
      }
      if (chosen.length) {
        const result = await (
          await stackStore()
        ).change((current) =>
          chosen.reduce(
            (next, stack) => copyItem(next, key, stack.id, now),
            current,
          ),
        )
        setStacks(result.doc)
      }
      setPlaced({
        category: categoryName,
        stacks: chosen.map((stack) => stack.name),
      })
      setTicked([])
      setCategory(UNSORTED)
      setNewName('')
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : `Could not make your version of this ${noun}.`
      setError(
        madeId
          ? `Your version is in My items, but it could not be placed: ${message} Place it on the Stacks page.`
          : message,
      )
    } finally {
      setBusy(false)
    }
  }

  const done = !!copy
  const stackList = stacks && stacks !== 'none' ? stacks.stacks : []
  const categoryList = categoryDoc?.categories ?? []
  const summary = [
    category === NEW
      ? newName.trim() || 'New category'
      : category === UNSORTED
        ? 'No category'
        : (categoryList.find((entry) => entry.id === category)?.name ??
          'No category'),
    ticked.length
      ? 'on ' +
        stackList
          .filter((stack) => ticked.includes(stack.id))
          .map((stack) => stack.name)
          .join(' and ')
      : 'on no AI yet',
  ].join(', ')
  const legend = 'px-4 pb-1 pt-3 text-xs font-semibold text-fg'
  const row =
    'flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 hover:bg-surface-2'
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-start gap-2">
        {install}
        <div ref={menuRef} className="relative">
          <HoverExplainer {...text.mine} hidden={open || done}>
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
                <Copy className="size-4" aria-hidden="true" />
              )}
              {done ? 'Made yours' : busy ? 'Making…' : 'Make my version'}
              {!done && !busy && (
                <ChevronDown className="size-4" aria-hidden="true" />
              )}
            </button>
          </HoverExplainer>
          {open && (
            <div
              role="group"
              aria-label={`Make your own version of this ${noun}`}
              className="fixed inset-x-4 bottom-4 z-40 max-h-[80vh] overflow-y-auto border border-line bg-surface text-sm shadow-lift sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:mt-2 sm:w-[22rem]"
            >
              <p className="px-4 pt-3 text-xs uppercase tracking-wide text-fg-muted">
                Your own copy, in My items
              </p>
              <fieldset>
                <legend className={legend}>1. Which category?</legend>
                {categories === null ? (
                  <p className="px-4 py-2 text-fg-muted" role="status">
                    Loading…
                  </p>
                ) : (
                  <ul>
                    {[{ id: UNSORTED, name: 'No category' }, ...categoryList].map(
                      (entry) => (
                        <li key={entry.id}>
                          <label className={row}>
                            <input
                              type="radio"
                              name="make-category"
                              checked={category === entry.id}
                              onChange={() => setCategory(entry.id)}
                              className="size-5 shrink-0 accent-fg"
                            />
                            <span className="font-semibold [overflow-wrap:anywhere]">
                              {entry.name}
                            </span>
                          </label>
                        </li>
                      ),
                    )}
                    {categoryDoc && (
                      <li>
                        <label className={row}>
                          <input
                            type="radio"
                            name="make-category"
                            checked={category === NEW}
                            onChange={() => setCategory(NEW)}
                            className="size-5 shrink-0 accent-fg"
                          />
                          <span className="text-fg-muted">+ New category</span>
                        </label>
                        {category === NEW && (
                          <div className="px-4 pb-2">
                            <input
                              type="text"
                              value={newName}
                              autoFocus
                              maxLength={60}
                              aria-label="New category name"
                              placeholder="For example, Marketing"
                              onChange={(event) =>
                                setNewName(event.target.value)
                              }
                              className="block h-10 w-full border border-line bg-surface px-3 text-fg"
                            />
                            {newName && newProblem && (
                              <p className="mt-1 text-xs text-danger-text">
                                {problemText[newProblem]}
                              </p>
                            )}
                          </div>
                        )}
                      </li>
                    )}
                  </ul>
                )}
              </fieldset>
              <fieldset className="mt-1 border-t border-line">
                <legend className="sr-only">2. Which AIs load it?</legend>
                <p aria-hidden="true" className={legend}>
                  2. Which AIs load it?
                </p>
                {stacks === null ? (
                  <p className="px-4 py-3 text-fg-muted" role="status">
                    Loading your AIs…
                  </p>
                ) : stackList.length === 0 ? (
                  <p className="px-4 py-3 text-fg-muted">
                    No AIs set up yet.{' '}
                    <Link to="/stacks" className={textLink}>
                      Set up stacks
                    </Link>{' '}
                    to load it in an AI. It still goes to My items.
                  </p>
                ) : (
                  <ul>
                    {stackList.map((stack) => (
                      <li key={stack.id}>
                        <label className={row}>
                          <input
                            type="checkbox"
                            checked={ticked.includes(stack.id)}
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
                    ))}
                  </ul>
                )}
              </fieldset>
              <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
                <span className="min-w-0 text-xs text-fg-muted [overflow-wrap:anywhere]">
                  {summary}
                </span>
                <button
                  type="button"
                  className={cn(primaryButtonClass, 'h-10 shrink-0 px-4')}
                  disabled={!!newProblem || categories === null}
                  onClick={() => void confirm()}
                >
                  Make it
                </button>
              </div>
            </div>
          )}
        </div>
        {id && <BookmarkButton kind={kind} id={id} compact={compact} explain />}
        {id && <InfoExplainer kind={kind} />}
      </div>
      {scripts && <ScriptNotice compact={compact} />}
      {copy && (
        <p role="status" className="text-xs text-fg-muted">
          Your version is in{' '}
          <Link to="/me" className={textLink}>
            My items
          </Link>
          {placed?.category ? `, in ${placed.category}` : ''}
          {placed && placed.stacks.length > 0
            ? `, on ${placed.stacks.join(' and ')}`
            : ''}
          . Edit it any time; the author’s updates won’t change it.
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
