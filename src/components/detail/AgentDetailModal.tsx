import {
  Braces,
  Eye,
  FileText,
  ListChecks,
  ShieldCheck,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { BlockPersonButton } from '@/components/blocks/BlockPersonButton'
import { ItemSaveActions } from './ItemSaveActions'
import { formatCount, formatRelativeTime } from '@/lib/format'
import { lockBodyScroll } from '@/lib/scrollLock'
import { TOOL_TYPE_LABELS, type AgentManifest, type AgentTool } from '@/types/agent'
import {
  fetchPublicOrigins,
  publicOriginLabel,
  type OriginApp,
} from '@/lib/portability'
import { VoteButtons } from '@/components/ratings/VoteButtons'
import { CommentsSection } from '@/components/ratings/CommentsSection'
import { mergeComments } from '@/lib/liveRatings'
import { useLiveRatings } from '@/components/ratings/useLiveRatings'
import { ReportDialog } from '@/components/ratings/ReportDialog'
import { ReportLink } from '@/components/legal/ReportLink'
import {
  fetchRatings,
  type RatingComment,
  type RatingData,
} from '@/services/ratings'
import { AuthorLink, cn, CopyButton } from '../ui'
import { ownerScopedId } from '@/lib/itemTitle'
import { SearchNameLine } from '@/components/seo/SearchNameLine'
import { agentInstallText } from '@/lib/installText'
import { InstallDialog } from './InstallDialog'
import { SchemaViewer } from './SchemaViewer'

type TabId = 'overview' | 'tools' | 'schema'

const TABS: readonly { id: TabId; label: string; icon: LucideIcon }[] = [
  { id: 'overview', label: 'Agent Details', icon: FileText },
  { id: 'tools', label: 'Required Tools', icon: Wrench },
  { id: 'schema', label: 'Output Format', icon: Braces },
]

// Controls inside the closed Install dialog still match the selector.
export function isAgentDialogTabStop(
  element: Pick<HTMLElement, 'tabIndex' | 'getClientRects'>,
): boolean {
  return element.tabIndex >= 0 && element.getClientRects().length > 0
}

interface AgentDetailModalProps {
  agent: AgentManifest
  onClose: () => void
  /**
   * False for an agent that is not in the public catalog (private, friends,
   * or still waiting for review). AI apps cannot load those, so the Install
   * dialog would hand out a request that does not work.
   */
  installable?: boolean
}

import { ItemNeeds } from '@/components/me/PublishingReview'
import { VerificationBadge } from '@/components/verification/VerificationBadge'

export function AgentDetailModal({
  agent,
  onClose,
  installable = true,
}: AgentDetailModalProps) {
  const { status, user } = useAuth()
  const uid = status === 'signed-in' && user ? user.uid : null
  const [tab, setTab] = useState<TabId>('overview')
  const tabs = TABS
  const dialogRef = useRef<HTMLDivElement>(null)
  const reportButtonRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const baseId = useId()
  const [originApp, setOriginApp] = useState<OriginApp | null>(null)
  const [rating, setRating] = useState<RatingData | null>(null)
  const live = useLiveRatings('agent', agent.id, agent.visibility === 'public')
  const [showReport, setShowReport] = useState(false)

  useEffect(() => {
    let active = true
    fetchRatings('agent', agent.id)
      .then((r) => {
        if (active) setRating(r)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [agent.id])

  useEffect(() => {
    let active = true
    if (agent.visibility === 'public') {
      fetchPublicOrigins()
        .then((origins) => {
          if (active) {
            setOriginApp(origins[`${agent.id}@${agent.version}`] ?? null)
          }
        })
        .catch(() => {})
    }
    return () => {
      active = false
    }
  }, [agent.id, agent.version, agent.visibility])

  // Lock page scroll, move focus in, and restore both on close.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    const unlock = lockBodyScroll()
    const dialog = dialogRef.current
    dialog?.focus()
    return () => {
      unlock()
      // Another dialog may still have focus after browser Back.
      const active = document.activeElement
      if (active === document.body || dialog?.contains(active)) {
        previouslyFocused?.focus()
      }
    }
  }, [])

  function onDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab') return
    // Keep keyboard focus inside the dialog.
    const controls = dialogRef.current?.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]',
    )
    const focusable = controls && [...controls].filter(isAgentDialogTabStop)
    if (!focusable || focusable.length === 0) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    const active = document.activeElement
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = tabs.findIndex((t) => t.id === tab)
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (delta === 0) return
    event.preventDefault()
    const next = TABS[(index + delta + TABS.length) % TABS.length]
    setTab(next.id)
    document.getElementById(`${baseId}-tab-${next.id}`)?.focus()
  }

  const saveable = agent.visibility === 'public' && uid !== agent.author.uid
  const install = (
    <InstallDialog
      kind="Agent"
      copy={{ kind: 'agent', id: agent.id }}
      name={agent.name}
      directText={agentInstallText(agent)}
      restricted={!installable}
      connectedText={installable ? `Use AgentLemon to load agent ${agent.id}@${agent.version} and follow its blueprint for my task.` : undefined}
      limitation={agent.tools_required.length ? 'This agent requires companion tools. Their actions may be unavailable until you connect those tools separately.' : 'This agent needs no companion tools.'}
    />
  )

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div
        className="absolute inset-0 bg-scrim/60"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onDialogKeyDown}
        className="relative flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-surface shadow-lift focus:outline-none sm:rounded-3xl"
      >
        <header className="px-5 pt-5 sm:px-7 sm:pt-7">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="break-all font-mono text-xs text-fg-muted">
                {ownerScopedId(agent.author.handle, agent.id)} · v{agent.version}
              </p>
              <h2 id={titleId} className="mt-2 text-lg font-semibold tracking-normal">
                {agent.name}
              </h2>
              <SearchNameLine kind="agent" id={agent.id} className="mt-1" />
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
                <AuthorLink author={agent.author} />
                <VoteButtons
                  kind="agent"
                  itemId={agent.id}
                  initialThumbsUp={
                    live.thumbs_up ?? rating?.thumbs_up ?? agent.stats.stars
                  }
                  initialThumbsDown={rating?.thumbs_down ?? 0}
                />
                {agent.stats.views > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <Eye className="size-3.5" />
                    {formatCount(agent.stats.views)} views
                  </span>
                )}
                <span>Updated {formatRelativeTime(agent.stats.updated_at)}</span>
                {!uid && (
                  <ReportLink
                    path={`/agents/${agent.id}`}
                    className="text-xs text-fg-muted hover:text-danger-text"
                  />
                )}
                {uid && uid !== agent.author.uid && (
                  <button
                    ref={reportButtonRef}
                    type="button"
                    onClick={() => setShowReport(true)}
                    className="text-xs text-fg-muted hover:text-danger-text"
                  >
                    Report
                  </button>
                )}
                {uid && uid !== agent.author.uid && (
                  <BlockPersonButton
                    uid={agent.author.uid}
                    handle={agent.author.handle}
                    className="text-xs text-fg-muted hover:text-danger-text"
                  />
                )}
              </div>
              {agent.visibility === 'public' && (
                <div className="mt-2">
                  <VerificationBadge kind="agent" id={agent.id} />
                </div>
              )}
              {publicOriginLabel(originApp) && (
                <p className="mt-1 text-xs text-fg-muted">
                  {publicOriginLabel(originApp)}
                </p>
              )}
              {saveable && (
                <>
                  {/* On phones the description comes before the buttons. */}
                  <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-fg-muted sm:hidden">
                    {agent.description}
                  </p>
                  <div className="mt-3">
                    <ItemSaveActions
                      kind="agent"
                      id={agent.id}
                      load={async () => agent}
                      install={install}
                    />
                  </div>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-surface-2 px-3 text-sm font-medium text-fg hover:bg-surface"
            >
              <X className="size-5" aria-hidden="true" />
              Close
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Agent details"
            onKeyDown={onTabKeyDown}
            className="-mx-1 mt-5 flex gap-1 overflow-x-auto border-b border-line px-1"
          >
            {tabs.map(({ id, label, icon: Icon }) => {
              const selected = tab === id
              return (
                <button
                  key={id}
                  id={`${baseId}-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`${baseId}-panel`}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setTab(id)}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2.5 text-sm font-medium transition',
                    selected
                      ? 'bg-accent text-accent-ink'
                      : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
                  )}
                >
                  <Icon className="size-4" />
                  {label}
                </button>
              )
            })}
          </div>
        </header>

        <div
          id={`${baseId}-panel`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${tab}`}
          className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-7"
        >
          {tab === 'overview' && (
            <div className="space-y-6">
              <ItemNeeds item={agent} privateOwner={agent.visibility === 'private' && uid === agent.author.uid} />
              <OverviewPanel agent={agent} rating={rating} liveComments={mergeComments(
                  rating?.comments,
                  live.comments,
                  live.moreComments,
                )} />
            </div>
          )}
          {tab === 'tools' && <ToolsPanel tools={agent.tools_required} />}
          {tab === 'schema' && (
            <div className="space-y-8">
              <SchemaViewer title="Input" filename="input_schema.json" schema={agent.input_schema} />
              <SchemaViewer
                title="Output"
                filename="output_schema.json"
                schema={agent.output_schema}
              />
            </div>
          )}
        </div>

        {!saveable && (
          <footer className="border-t border-line px-5 py-4 sm:px-7">{install}</footer>
        )}
      </div>

      {showReport && (
        <ReportDialog
          kind="agent"
          itemId={agent.id}
          targetType="item"
          targetId={agent.id}
          onClose={() => {
            setShowReport(false)
            const returnTarget = reportButtonRef.current ?? dialogRef.current
            returnTarget?.focus()
          }}
        />
      )}
    </div>
  )
}

function OverviewPanel({
  agent,
  rating,
  liveComments,
}: {
  agent: AgentManifest
  rating: RatingData | null
  liveComments: RatingComment[] | null
}) {
  const { system_prompt, instructions, verification_rules } = agent.prompt_blueprint
  return (
    <div className="space-y-7">
      <section>
        <p className="leading-relaxed text-fg">{agent.description}</p>
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Tags">
          {agent.tags.map((tag) => (
            <li
              key={tag}
              className="rounded-md bg-surface-2 px-2 py-0.5 text-xs text-fg-muted"
            >
              #{tag}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Agent Instructions</h3>
          <CopyButton text={system_prompt} label="Copy Agent Instructions" />
        </div>
        <blockquote className="rounded-2xl border-l-2 border-line bg-surface-2 p-4 text-sm leading-relaxed text-fg">
          {system_prompt}
        </blockquote>
      </section>

      <section>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
          <ListChecks className="size-4 text-accent-fg" />
          How the agent works, step by step
        </h3>
        <ol className="space-y-2.5">
          {instructions.map((step, index) => (
            <li key={index} className="flex gap-3 text-sm text-fg">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-semibold text-accent-fg">
                {index + 1}
              </span>
              <span className="pt-0.5">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      {verification_rules.length > 0 && (
        <section>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <ShieldCheck className="size-4 text-accent-fg" />
            How it checks its work
          </h3>
          <ul className="space-y-2">
            {verification_rules.map((rule, index) => (
              <li
                key={index}
                className="rounded-2xl bg-page px-4 py-3 text-sm text-fg"
              >
                {rule}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="pt-4 border-t border-line">
        <h3 className="mb-3 text-sm font-semibold">Comments</h3>
        <CommentsSection
          kind="agent"
          itemId={agent.id}
          initialComments={liveComments ?? rating?.comments ?? []}
          authorUid={agent.author.uid}
        />
      </section>
    </div>
  )
}

const TOOL_TYPE_STYLES: Record<AgentTool['type'], string> = {
  mcp_tool: 'text-accent-fg',
  python_function: 'text-accent-fg',
  rest_api: 'text-accent-fg',
}

function ToolsPanel({ tools }: { tools: AgentTool[] }) {
  if (tools.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-fg-muted">
        This agent needs no companion tools. It runs on the model alone.
      </p>
    )
  }

  return (
    <ul className="space-y-3">
      {tools.map((tool) => (
        <li
          key={`${tool.type}:${tool.name}`}
          className="rounded-2xl bg-page p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all font-mono text-sm font-medium">{tool.name}</code>
            <span
              className={cn(
                'eyebrow',
                TOOL_TYPE_STYLES[tool.type],
              )}
            >
              {TOOL_TYPE_LABELS[tool.type]}
            </span>
          </div>
          <p className="mt-1.5 text-sm text-fg-muted">{tool.description}</p>
          {tool.endpoint && (
            <div className="mt-3 flex items-center gap-2 rounded-full bg-surface py-1.5 pl-4 pr-1.5">
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-fg-muted">
                {tool.endpoint}
              </code>
              <CopyButton text={tool.endpoint} label="Copy endpoint" />
            </div>
          )}
        </li>
      ))}
    </ul>
  )
}
