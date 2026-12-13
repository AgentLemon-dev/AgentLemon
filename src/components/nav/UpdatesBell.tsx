import { Bell, Check, Copy, X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { agentRepository } from '@/lib/agentRepository'
import { formatRelativeTime } from '@/lib/format'
import { copyText, COPY_CONFIRMATION_MS } from '@/lib/clipboard'
import { skillRepository } from '@/lib/skillRepository'
import {
  applyUpdateKeep,
  findUpdates,
  updatePrompt,
  type PinKey,
  type PinUpdate,
  type StackPinsDoc,
} from '@/lib/stackPins'
import { Link } from '@/router/Router'
import { cn } from '../ui'
import { ReviewNoticeList, useReviewNotices } from './ReviewNotices'

type Phase = 'idle' | 'loading' | 'ready' | 'error'

/** Public versions and update times by key. Null when the files could not be read. */
async function currentVersions(): Promise<{
  versions: Map<PinKey, string>
  updated: Map<PinKey, string>
} | null> {
  const [skills, agents] = await Promise.all([
    skillRepository.listSkills(),
    agentRepository.listAgents(),
  ])
  if (skills.state === 'error') return null
  const versions = new Map<PinKey, string>()
  const updated = new Map<PinKey, string>()
  for (const skill of skills.skills) {
    versions.set(`skill:${skill.id}`, skill.version)
    updated.set(`skill:${skill.id}`, skill.stats.updated_at)
  }
  for (const agent of agents) {
    versions.set(`agent:${agent.id}`, agent.version)
    updated.set(`agent:${agent.id}`, agent.stats.updated_at)
  }
  return { versions, updated }
}

/**
 * The update bell, next to the account picture. It lists public items pinned
 * in the user's stacks whose author has published a newer version. Nothing
 * updates by itself: Copy prompt asks the user's AI what changed, and the user
 * decides on the item page. Dismissing ("Keep vX") is stored on the pin.
 * Shown to signed-in users only. The panel opens against the right edge of
 * the bar, under the account picture.
 */
export function UpdatesBell() {
  const { status, user } = useAuth()
  if (status !== 'signed-in' || !user) return null
  return <BellPanel key={user.uid} uid={user.uid} />
}

function BellPanel({ uid }: { uid: string }) {
  const { notices, dismiss } = useReviewNotices(uid)
  const [phase, setPhase] = useState<Phase>('idle')
  const [updates, setUpdates] = useState<PinUpdate[]>([])
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const pins = useRef<StackPinsDoc | null>(null)
  const panelId = useId()
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let active = true
    setPhase('loading')
    void (async () => {
      try {
        const { stackPinStore } = await import('@/services/stackStore')
        const doc = await (await stackPinStore()).load()
        pins.current = doc
        if (Object.keys(doc.pins).length === 0) {
          if (active) setPhase('ready')
          return
        }
        const current = await currentVersions()
        if (!active) return
        setUpdates(
          current ? findUpdates(doc, current.versions, current.updated) : [],
        )
        setPhase(current ? 'ready' : 'error')
      } catch {
        if (active) setPhase('error')
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    button.current?.focus()
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    const onDown = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) close()
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open, close])

  async function copy(update: PinUpdate) {
    const result = await copyText(updatePrompt(update))
    if (result === 'copied') {
      setCopied(update.key)
      setFailed(null)
      window.setTimeout(() => setCopied(null), COPY_CONFIRMATION_MS)
    } else setFailed(update.key)
  }

  async function keep(update: PinUpdate) {
    try {
      const { stackPinStore } = await import('@/services/stackStore')
      await (
        await stackPinStore()
      ).change((doc) => applyUpdateKeep(doc, update, new Date()))
      setUpdates((list) => list.filter((entry) => entry.key !== update.key))
    } catch {
      setFailed(update.key)
    }
  }

  const count = updates.length + notices.length
  const label = count > 0 ? `Updates, ${count} new` : 'Updates, nothing new'

  return (
    <div ref={root} className="mr-1">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'relative inline-flex size-10 items-center justify-center rounded-full text-fg transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg',
          open && 'bg-surface-2',
        )}
      >
        <Bell className="size-5" aria-hidden="true" />
        {count > 0 && (
          <span className="absolute right-0.5 top-0.5 grid min-w-[18px] place-items-center rounded-full border-2 border-page bg-lemon px-0.5 text-[11px] font-bold leading-[14px] text-accent-ink">
            {count}
          </span>
        )}
      </button>
      {open && (
        <>
          <div
            id={panelId}
            role="dialog"
            aria-label="Updates"
            className="fixed inset-0 z-50 overflow-y-auto bg-page md:absolute md:border md:border-line md:shadow-lift md:inset-x-auto md:bottom-auto md:right-0 md:top-12 md:max-h-[70vh] md:w-[400px] md:rounded-3xl"
          >
            <div className="sticky top-0 flex items-center justify-between border-b border-line bg-page px-4 py-2 font-semibold">
              <span>Updates</span>
              <button
                type="button"
                onClick={close}
                aria-label="Close updates"
                className="inline-flex size-10 items-center justify-center rounded-full text-fg transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg md:hidden"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            <ReviewNoticeList
              notices={notices}
              onDismiss={dismiss}
              onNavigate={() => setOpen(false)}
            />
            {phase !== 'ready' && updates.length === 0 ? (
              <p className="px-4 py-6 text-sm text-fg-muted">
                {phase === 'error'
                  ? 'Updates could not be checked right now. Try again later.'
                  : 'Checking your pinned items…'}
              </p>
            ) : updates.length === 0 ? (
              notices.length === 0 && (
                <p className="px-4 py-6 text-sm text-fg-muted">
                  Nothing new. When the author of an item you pinned in a stack
                  publishes a new version, it shows up here. You also see when a
                  review decides one of your own items.
                </p>
              )
            ) : (
              <ul className="max-md:space-y-2.5 max-md:p-3">
                {updates.map((update) => (
                  <li
                    key={update.key}
                    className="space-y-2 border-b border-line px-4 py-3.5 last:border-b-0 max-md:rounded-2xl max-md:border-0 max-md:bg-surface"
                  >
                    <p className="[overflow-wrap:anywhere]">
                      <span className="mr-1.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-fg-muted">
                        {update.kind}
                      </span>
                      <span className="font-semibold">{update.name}</span>
                    </p>
                    <p className="text-sm text-fg-muted">
                      {update.to ? (
                        <>
                          <span className="font-mono text-[13px]">
                            v{update.from} → v{update.to}
                          </span>
                          {' · '}
                        </>
                      ) : (
                        <>No longer public · </>
                      )}
                      by {update.author}
                      {update.updated &&
                        ` · updated ${formatRelativeTime(update.updated)}`}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void copy(update)}
                        className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-accent px-3.5 text-[13px] font-semibold text-accent-ink"
                      >
                        {copied === update.key ? (
                          <Check className="size-4" aria-hidden="true" />
                        ) : (
                          <Copy className="size-4" aria-hidden="true" />
                        )}
                        {copied === update.key ? 'Copied' : 'Copy prompt'}
                      </button>
                      <Link
                        to={
                          update.kind === 'skill'
                            ? `/skills/${update.id}`
                            : `/agents?agent=${update.id}`
                        }
                        onClick={() => setOpen(false)}
                        className="inline-flex h-9 items-center whitespace-nowrap rounded-full bg-surface-2 px-3.5 text-[13px] font-semibold"
                      >
                        View item
                      </Link>
                      <button
                        type="button"
                        onClick={() => void keep(update)}
                        className="inline-flex h-9 items-center whitespace-nowrap rounded-full bg-surface-2 px-3.5 text-[13px] font-semibold"
                      >
                        Keep v{update.from}
                      </button>
                    </div>
                    {failed === update.key && (
                      <p role="alert" className="text-xs text-danger-text">
                        That did not work. Try again.
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="border-t border-line bg-surface px-4 py-3 text-xs text-fg-muted max-md:border-0 max-md:bg-transparent">
              Nothing updates on its own. Paste the prompt into your AI to see
              what changed, then decide on the item page.
            </p>
          </div>
        </>
      )}
    </div>
  )
}
