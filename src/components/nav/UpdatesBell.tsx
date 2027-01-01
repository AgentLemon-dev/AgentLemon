import { Bell, Check, Copy, X } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { agentRepository } from '@/lib/agentRepository'
import { formatRelativeTime } from '@/lib/format'
import { copyText, COPY_CONFIRMATION_MS } from '@/lib/clipboard'
import { latest } from '@/lib/liveCatalog'
import { skillRepository } from '@/lib/skillRepository'
import {
  applyUpdateKeep,
  findUpdates,
  updatePrompt,
  type PinKey,
  type PinUpdate,
  type StackPinsDoc,
} from '@/lib/stackPins'
import { newestFirst } from '@/lib/bellAlerts'
import { Link } from '@/router/Router'
import {
  FollowRequestRow,
  NewFollowersRow,
  SavedAlertRow,
  useBellAlerts,
  type PinInfo,
} from './BellAlerts'
import { cn } from '../ui'
import { ReviewNoticeRow, useReviewNotices } from './ReviewNotices'
import {
  PulledNoticeRow,
  RestoredPulledNoticeRow,
  usePulledNotices,
} from './PulledNotices'
import { CopyUpdateRow, useCopyUpdates } from './CopyUpdates'
import { RemovalNoticeRow, useRemovalNotices } from './RemovalNotices'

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
  for (const skill of await latest('skills', skills.skills)) {
    versions.set(`skill:${skill.id}`, skill.version)
    updated.set(`skill:${skill.id}`, skill.stats.updated_at)
  }
  for (const agent of await latest('agents', agents)) {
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

/** An open tab checks again when it is looked at, at most this often. */
const RECHECK_MS = 5 * 60 * 1000

/** Goes up when the bell is due for another check. */
function useRecheck(open: boolean) {
  const [epoch, setEpoch] = useState(0)
  const checked = useRef(Date.now())
  useEffect(() => {
    const due = () => {
      if (document.hidden || Date.now() - checked.current < RECHECK_MS) return
      checked.current = Date.now()
      setEpoch((value) => value + 1)
    }
    if (open) due()
    document.addEventListener('visibilitychange', due)
    return () => document.removeEventListener('visibilitychange', due)
  }, [open])
  return epoch
}

const pinAlertId = (update: PinUpdate) =>
  `${update.key}@${update.to ?? 'removed'}`

function BellPanel({ uid }: { uid: string }) {
  const [open, setOpen] = useState(false)
  const epoch = useRecheck(open)
  const { notices, dismiss } = useReviewNotices(uid, epoch)
  const copies = useCopyUpdates(epoch)
  const removals = useRemovalNotices(uid, epoch)
  const [phase, setPhase] = useState<Phase>('idle')
  const [updates, setUpdates] = useState<PinUpdate[]>([])
  const [copied, setCopied] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [pinInfo, setPinInfo] = useState<PinInfo | null>(null)
  const { user } = useAuth()
  const extra = useBellAlerts(user?.uid ?? '', pinInfo)
  const pins = useRef<StackPinsDoc | null>(null)
  const panelId = useId()
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let active = true
    if (epoch === 0) setPhase('loading')
    void (async () => {
      try {
        const { stackPinStore } = await import('@/services/stackStore')
        const doc = await (await stackPinStore()).load()
        pins.current = doc
        const keys = new Set(Object.keys(doc.pins))
        if (Object.keys(doc.pins).length === 0) {
          if (active) {
            setPinInfo({ keys, alertIds: [] })
            setPhase('ready')
          }
          return
        }
        const current = await currentVersions()
        if (!active) return
        const found = current
          ? findUpdates(doc, current.versions, current.updated)
          : []
        setUpdates(found)
        setPinInfo({ keys, alertIds: found.map(pinAlertId) })
        setPhase(current ? 'ready' : 'error')
      } catch {
        if (active) {
          setPhase('error')
          setPinInfo({ keys: new Set(), alertIds: [] })
        }
      }
    })()
    return () => {
      active = false
    }
  }, [epoch])

  const pulled = usePulledNotices(uid, pinInfo?.keys ?? null, epoch)
  // A removed item gets its own notice, not an update offer.
  const pinUpdates = updates.filter((update) => !pulled.gone.has(update.key))
  const alerts = extra.alerts.filter(
    (alert) => !('key' in alert && pulled.gone.has(alert.key)),
  )
  const copyUpdates = copies.updates.filter(
    (update) => !pulled.keys.has(update.source),
  )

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

  const count =
    removals.length +
    pinUpdates.length +
    copyUpdates.length +
    alerts.length +
    notices.length +
    pulled.notices.length +
    pulled.restored.length
  const feed = newestFirst([
    ...pulled.restored.map((notice) => ({
      type: 'restored' as const,
      at: notice.at,
      notice,
    })),
    ...pulled.notices.map((notice) => ({
      type: 'pulled' as const,
      at: notice.at,
      notice,
    })),
    ...copyUpdates.map((update) => ({
      type: 'copy' as const,
      at: update.updated,
      update,
    })),
    ...pinUpdates.map((update) => ({
      type: 'pin' as const,
      at: update.updated ?? extra.pinAt[pinAlertId(update)] ?? '',
      update,
    })),
    ...alerts.map((alert) => ({
      type: 'alert' as const,
      at: alert.at,
      alert,
    })),
    ...notices.map((notice) => ({
      type: 'review' as const,
      at: notice.at,
      notice,
    })),
  ])
  const label = count > 0 ? `Updates, ${count} new` : 'Updates, nothing new'

  return (
    <div ref={root} className="mr-1">
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-r="control"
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
            {phase !== 'ready' && count === 0 ? (
              <p className="px-4 py-6 text-sm text-fg-muted">
                {phase === 'error'
                  ? 'Updates could not be checked right now. Try again later.'
                  : 'Checking for updates…'}
              </p>
            ) : count === 0 ? (
              <p className="px-4 py-6 text-sm text-fg-muted">
                Nothing new. Changes to items you saved or liked, review results
                for your own items, and follow requests show up here.
              </p>
            ) : (
              <ul className="max-md:space-y-2.5 max-md:p-3">
                {removals.map((notice) => (
                  <RemovalNoticeRow
                    key={notice.id}
                    notice={notice}
                    onNavigate={() => setOpen(false)}
                  />
                ))}
                {feed.map((entry) => {
                  if (entry.type === 'pulled')
                    return (
                      <PulledNoticeRow
                        key={entry.notice.key}
                        notice={entry.notice}
                        onDismiss={pulled.dismiss}
                        onNavigate={() => setOpen(false)}
                      />
                    )
                  if (entry.type === 'restored')
                    return (
                      <RestoredPulledNoticeRow
                        key={`restored:${entry.notice.key}`}
                        notice={entry.notice}
                        onDismiss={pulled.dismissRestored}
                        onNavigate={() => setOpen(false)}
                      />
                    )
                  if (entry.type === 'copy')
                    return (
                      <CopyUpdateRow
                        key={`copy:${entry.update.key}`}
                        update={entry.update}
                        onDone={copies.done}
                        onNavigate={() => setOpen(false)}
                      />
                    )
                  if (entry.type === 'review')
                    return (
                      <ReviewNoticeRow
                        key={entry.notice.key}
                        notice={entry.notice}
                        onDismiss={dismiss}
                        onNavigate={() => setOpen(false)}
                      />
                    )
                  if (entry.type === 'alert')
                    return entry.alert.kind === 'saved-version' ? (
                      <SavedAlertRow
                        key={entry.alert.key}
                        alert={entry.alert}
                        onDismiss={extra.dismissSaved}
                        onNavigate={() => setOpen(false)}
                      />
                    ) : entry.alert.kind === 'new-followers' ? (
                      <NewFollowersRow
                        key={entry.alert.key}
                        alert={entry.alert}
                        people={extra.people}
                        onDismiss={extra.dismissFollowers}
                      />
                    ) : (
                      <FollowRequestRow
                        key={entry.alert.key}
                        alert={entry.alert}
                        person={extra.people[entry.alert.uid]}
                        onDone={extra.remove}
                      />
                    )
                  const update = entry.update
                  return (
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
                              : `/agents/${update.id}`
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
                  )
                })}
              </ul>
            )}
            <p className="border-t border-line bg-surface px-4 py-3 text-xs text-fg-muted max-md:border-0 max-md:bg-transparent">
              Nothing changes your copy unless you choose it.
            </p>
          </div>
        </>
      )}
    </div>
  )
}
