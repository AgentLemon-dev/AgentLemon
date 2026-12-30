import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { cn } from '@/components/ui'
import { isOfficialAccount } from '@/lib/blockedUsers'
import { CHAT_LINK_REL, chatItemKey, chatParts } from '@/lib/chat'
import type { HomeItem } from '@/lib/homeFeed'
import { Link } from '@/router/Router'
import type { ChatMessage } from '@/services/chat'
import { ChatItemCard } from './ChatItemCard'
import type { MessageAction } from './MessageActionDialog'

const stamp = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
})
const actionLabels = {
  report: 'Report',
  block: 'Block',
  delete: 'Delete',
  mute: 'Mute in this room',
  ban: 'Ban from chat',
}

export function ChatMessageRow({
  message,
  uid,
  admin,
  catalog,
  act,
}: {
  message: ChatMessage
  uid: string
  admin: boolean
  catalog: ReadonlyMap<string, HomeItem>
  act: (action: MessageAction, trigger: HTMLButtonElement) => void
}) {
  const [open, setOpen] = useState(false)
  const [openUp, setOpenUp] = useState(false)
  const menuId = useId()
  const menu = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target))
        setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const date = message.created_at.toDate()
  const actions: MessageAction[] = ['report']
  if (
    uid !== message.author_uid &&
    !isOfficialAccount({
      uid: message.author_uid,
      handle: message.author_handle,
    })
  )
    actions.push('block')
  if (admin || uid === message.author_uid) actions.push('delete')
  if (admin) actions.push('mute', 'ban')
  const parts = message.deleted ? [] : chatParts(message.text)
  const linked = new Set(
    parts.flatMap((part) =>
      typeof part !== 'string' && part.item ? [chatItemKey(part.item)] : [],
    ),
  )
  const cards = message.items.flatMap((ref) => {
    const key = chatItemKey(ref)
    const item = catalog.get(key)
    return linked.has(key) && item ? [item] : []
  })
  // A link that shows as a card is not repeated as raw text above it.
  const shown = new Set(cards.map(chatItemKey))
  const text = parts.flatMap<ReactNode>((part, index) => {
    if (typeof part === 'string') return [part]
    if (part.item && shown.has(chatItemKey(part.item))) return []
    const className = 'rounded text-accent-fg underline underline-offset-2'
    if (!part.domain)
      return [
        <Link
          key={index}
          to={part.href}
          rel={CHAT_LINK_REL}
          className={className}
        >
          {part.text}
        </Link>,
      ]
    return [
      <a
        key={index}
        href={part.href}
        rel={CHAT_LINK_REL}
        target="_blank"
        className={className}
      >
        {part.text}{' '}
        <span className="text-xs text-fg-muted">({part.domain})</span>
      </a>,
    ]
  })
  return (
    <li className="flex min-w-0 items-start gap-2 rounded-xl px-2 py-2.5 sm:gap-3 sm:px-3">
      <span
        aria-hidden="true"
        className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-semibold uppercase text-accent-fg sm:size-9"
      >
        {message.author_handle.slice(0, 1)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <Link
            to={`/u/${message.author_handle}`}
            className="rounded text-sm font-semibold text-fg hover:underline"
          >
            @{message.author_handle}
          </Link>
          <time dateTime={date.toISOString()} className="text-xs text-fg-muted">
            {stamp.format(date)}
          </time>
        </div>
        {message.deleted ? (
          <p className="mt-1 text-fg-muted italic">Message deleted.</p>
        ) : (
          <>
            {text.some((part) => typeof part !== 'string' || part.trim()) && (
              <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {text}
              </p>
            )}
            {cards.length > 0 && (
              <div className="mt-2 grid max-w-lg gap-1.5">
                {cards.map((item) => (
                  <ChatItemCard key={chatItemKey(item)} item={item} />
                ))}
              </div>
            )}
          </>
        )}
      </div>
      {(!message.deleted || admin) && (
        <div
          ref={menu}
          className="relative shrink-0"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && open) {
              event.stopPropagation()
              setOpen(false)
              button.current?.focus()
            }
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setOpen(false)
          }}
        >
          <button
            type="button"
            ref={button}
            aria-label={`Actions for message from @${message.author_handle}`}
            aria-expanded={open}
            aria-controls={menuId}
            onClick={(event) => {
              const edge = event.currentTarget
                .closest('[data-chat-scroller]')
                ?.getBoundingClientRect()
              const control = event.currentTarget.getBoundingClientRect()
              setOpenUp(
                !!edge &&
                  edge.bottom - control.bottom < 208 &&
                  control.top - edge.top > edge.bottom - control.bottom,
              )
              setOpen((value) => !value)
            }}
            className="grid size-8 place-items-center rounded-full text-fg-muted hover:bg-surface-2 hover:text-fg"
          >
            <Ellipsis className="size-5" aria-hidden="true" />
          </button>
          <div
            id={menuId}
            hidden={!open}
            data-popover
            className={cn(
              'absolute right-0 z-10 w-44 rounded-xl border border-line bg-surface p-1 shadow-lift',
              openUp ? 'bottom-full mb-1' : 'top-full mt-1',
            )}
          >
            {(message.deleted
              ? actions.filter(
                  (action) => action === 'mute' || action === 'ban',
                )
              : actions
            ).map((action) => (
              <button
                type="button"
                key={action}
                onClick={() => {
                  setOpen(false)
                  if (button.current) act(action, button.current)
                }}
                className="block w-full rounded-lg px-2.5 py-2 text-left text-sm hover:bg-surface-2 focus-visible:outline-offset-[-2px]"
              >
                {actionLabels[action]}
              </button>
            ))}
          </div>
        </div>
      )}
    </li>
  )
}
