import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { agentRepository } from '@/lib/agentRepository'
import {
  findCopyUpdates,
  splitKey,
  type CopyKey,
  type CopyUpdate,
  type CurrentOriginal,
} from '@/lib/savedCopies'
import { isBlockedUser, useBlockedUsers } from '@/lib/blockedUsers'
import { latest } from '@/lib/liveCatalog'
import { skillRepository } from '@/lib/skillRepository'
import { Link } from '@/router/Router'
import type { Stack, StacksDoc } from '@/types/stack'
import { cn, primaryButtonClass, secondaryButtonClass } from '../ui'

/** The newest public version of every item a copy came from. */
export async function currentOriginals(
  keys: readonly CopyKey[],
): Promise<Map<CopyKey, CurrentOriginal>> {
  const kinds = new Set(keys.map((key) => splitKey(key).kind))
  const current = new Map<CopyKey, CurrentOriginal>()
  const add = (
    kind: string,
    items: readonly {
      id: string
      version: string
      stats: { updated_at: string }
    }[],
  ) => {
    for (const item of items)
      current.set(`${kind}:${item.id}` as CopyKey, {
        version: item.version,
        updated: item.stats.updated_at,
      })
  }
  if (kinds.has('skill')) {
    const skills = await skillRepository.listSkills()
    if (skills.state !== 'error')
      add('skill', await latest('skills', skills.skills))
  }
  if (kinds.has('agent'))
    add('agent', await latest('agents', await agentRepository.listAgents()))
  if (kinds.has('council')) {
    const { publicCouncils } = await import('@/services/councilPublic')
    add('council', await publicCouncils.list())
  }
  return current
}

/** True while the person's copy is still in their account. */
export async function copyExists(key: CopyKey): Promise<boolean> {
  const { kind, id } = splitKey(key)
  const apis = {
    agent: async () => (await import('@/services/agents')).getAgentRecord(id),
    skill: async () => (await import('@/services/skills')).getSkillRecord(id),
    council: async () =>
      (await (await import('@/services/councilStore')).councilStore()).get(id),
  }
  return apis[kind]().then(Boolean, () => false)
}

/** The person's copies whose original has changed. */
export function useCopyUpdates(epoch = 0) {
  const [updates, setUpdates] = useState<CopyUpdate[]>([])

  const load = useCallback(async () => {
    try {
      const { savedCopiesStore } = await import('@/services/savedCopiesStore')
      const doc = await (await savedCopiesStore()).load()
      const sources = Object.values(doc.copies).map((copy) => copy.source)
      if (sources.length === 0) return []
      const current = await currentOriginals(sources)
      const found = findCopyUpdates(doc, current)
      if (found.length === 0) return []
      // Drop notices for copies the person has since deleted.
      const exists = await Promise.all(
        found.map((update) => copyExists(update.key)),
      )
      return found.filter((_, index) => exists[index])
    } catch {
      return []
    }
  }, [])

  useEffect(() => {
    let live = true
    void load().then((found) => live && setUpdates(found))
    return () => {
      live = false
    }
  }, [load, epoch])

  const done = useCallback((key: CopyKey) => {
    setUpdates((list) => list.filter((update) => update.key !== key))
  }, [])

  // Nothing from someone the person has blocked.
  const blocked = useBlockedUsers()
  return {
    updates: updates.filter(
      (update) => !isBlockedUser(blocked, { handle: update.author }),
    ),
    done,
  }
}

const pill =
  'inline-flex h-9 items-center whitespace-nowrap rounded-full bg-surface-2 px-3.5 text-[13px] font-semibold disabled:opacity-50'

/** One changed original: Replace mine, Keep mine or Save both. */
export function CopyUpdateRow({
  update,
  onDone,
  onNavigate,
}: {
  update: CopyUpdate
  onDone: (key: CopyKey) => void
  onNavigate: () => void
}) {
  const { user } = useAuth()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [replaced, setReplaced] = useState<{ staged: boolean } | null>(null)
  const [both, setBoth] = useState<{ key: CopyKey; name: string } | null>(null)
  const [stacks, setStacks] = useState<StacksDoc | null>(null)
  const [added, setAdded] = useState<string[]>([])
  const { kind } = splitKey(update.key)
  const source = splitKey(update.source)

  async function run(work: () => Promise<void>) {
    if (!user) return
    setAsking(false)
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That did not work.')
    } finally {
      setBusy(false)
    }
  }

  const replace = () =>
    run(async () => {
      const { replaceMine } = await import('@/services/saveCopy')
      setReplaced(await replaceMine(update))
    })
  const keep = () =>
    run(async () => {
      const { keepMine } = await import('@/services/saveCopy')
      await keepMine(update)
      onDone(update.key)
    })
  const saveBoth = () =>
    run(async () => {
      const api = await import('@/services/saveCopy')
      setBoth(await api.saveBoth(update))
      const { stackStore } = await import('@/services/stackStore')
      setStacks((await (await stackStore()).load()).doc)
    })
  const putOn = (stack: Stack) =>
    run(async () => {
      const { stackStore } = await import('@/services/stackStore')
      const { copyItem } = await import('@/lib/stacks')
      await (
        await stackStore()
      ).change((doc) => copyItem(doc, both!.key, stack.id, new Date()))
      setAdded((list) => [...list, stack.id])
    })

  return (
    <li className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0 max-md:rounded-2xl max-md:border-0 max-md:bg-surface">
      <p className="[overflow-wrap:anywhere]">
        <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
          {kind}
        </span>
        <span className="font-semibold">{update.name}</span>
      </p>
      {replaced ? (
        <p role="status" className="text-sm">
          {replaced.staged
            ? 'Sent for review. Your public copy stays as it is until the change is published, which can be before AgentLemon’s check finishes.'
            : 'Your copy now matches the new version.'}
        </p>
      ) : both ? (
        <>
          <p role="status" className="text-sm [overflow-wrap:anywhere]">
            Saved <b>{both.name}</b> as a new copy. Your old one is unchanged.
          </p>
          {stacks && stacks.stacks.length > 0 && (
            <>
              <p className="text-sm text-fg-muted">Put the new one on an AI?</p>
              <div className="flex flex-wrap gap-2">
                {stacks.stacks.map((stack) => (
                  <button
                    key={stack.id}
                    type="button"
                    className={pill}
                    disabled={busy || added.includes(stack.id)}
                    onClick={() => void putOn(stack)}
                  >
                    {added.includes(stack.id) ? 'On ' : '+ '}
                    {stack.name}
                  </button>
                ))}
              </div>
            </>
          )}
          <button
            type="button"
            className="text-sm font-semibold underline underline-offset-4"
            onClick={() => onDone(update.key)}
          >
            Done
          </button>
        </>
      ) : (
        <>
          <p className="text-sm text-fg-muted">
            @{update.author} changed the original
            {update.from !== update.to && (
              <>
                {' · '}
                <span className="font-mono text-[13px]">
                  v{update.from} → v{update.to}
                </span>
              </>
            )}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              className={cn(pill, 'bg-accent text-accent-ink')}
              onClick={() => setAsking(true)}
            >
              Replace mine
            </button>
            <button
              type="button"
              disabled={busy}
              className={pill}
              onClick={() => void keep()}
            >
              Keep mine
            </button>
            <button
              type="button"
              disabled={busy}
              className={pill}
              onClick={() => void saveBoth()}
            >
              Save both
            </button>
          </div>
          <Link
            to={`/${source.kind}s/${encodeURIComponent(source.id)}`}
            onClick={onNavigate}
            className="inline-block text-sm font-semibold underline underline-offset-4"
          >
            See the new version
          </Link>
        </>
      )}
      {busy && (
        <p role="status" className="text-xs text-fg-muted">
          Working…
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-danger-text">
          {error}
        </p>
      )}
      {asking && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center pb-[84px] sm:items-center sm:pb-0">
          <button
            type="button"
            aria-label="Cancel"
            className="absolute inset-0 bg-scrim/60"
            onClick={() => setAsking(false)}
          />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="Replace your copy?"
            className="relative w-full border-t border-fg bg-surface px-5 pb-6 pt-5 text-left shadow-lift sm:w-[24rem] sm:border"
          >
            <p className="mb-2 text-base font-semibold">Replace your copy?</p>
            <p className="mb-2 text-sm [overflow-wrap:anywhere]">
              Your copy of {update.name} becomes the new version.{' '}
              <b>Any edits you made will be lost.</b> This can’t be undone.
            </p>
            <p className="text-sm text-fg-muted">
              It keeps its category and AIs.
            </p>
            <div className="mt-5 space-y-2">
              <button
                type="button"
                className={cn(primaryButtonClass, 'h-11 w-full')}
                onClick={() => void replace()}
              >
                Replace mine
              </button>
              <button
                type="button"
                className={cn(secondaryButtonClass, 'h-11 w-full')}
                onClick={() => void saveBoth()}
              >
                Save both instead
              </button>
              <button
                type="button"
                autoFocus
                className="h-11 w-full text-sm font-semibold text-fg-muted"
                onClick={() => setAsking(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </li>
  )
}
