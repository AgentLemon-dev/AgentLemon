import { CompanyOffNote } from '@/components/company/CompanyOff'
import { useCompanyOff } from '@/lib/companyLimits'
import { useEffect, useState, type FormEvent } from 'react'
import { Send, Share2 } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import {
  inputClass,
  primaryButton,
  secondaryButton,
  textLink,
} from '@/components/studio/parts'
import {
  appendChatItemLink,
  chatItemKey,
  chatItemRefs,
  MAX_CHAT_ITEMS,
  MAX_MESSAGE_LENGTH,
  trimChatText,
} from '@/lib/chat'
import type { HomeItem } from '@/lib/homeFeed'
import { ChatSharePicker } from './ChatSharePicker'
import { UsernamePrompt } from '@/components/skills/UsernamePrompt'
import { Link } from '@/router/Router'
import {
  postChatMessage,
  watchChatRestriction,
  watchLastChatPost,
  type ChatRestriction,
  type ChatRoom,
} from '@/services/chat'

type PostingState = {
  postedAt?: number | null
  mute?: ChatRestriction | null
  ban?: ChatRestriction | null
}

function active(restriction: ChatRestriction | null | undefined, now: number) {
  return (
    !!restriction &&
    (restriction.ends_at === null || restriction.ends_at.toMillis() > now)
  )
}

export function ChatComposer({
  room,
  uid,
  handle,
  onHandle,
  catalog,
}: {
  room: ChatRoom
  uid: string
  handle: string | null | undefined
  /** Called with the new username when the person picks one here. */
  onHandle?: (handle: string) => void
  catalog: ReadonlyMap<string, HomeItem> | null
}) {
  const { user } = useAuth()
  const postingOff = useCompanyOff('rooms')
  const [state, setState] = useState<PostingState>({})
  const [text, setText] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState('')
  const [localPost, setLocalPost] = useState(0)
  const [picking, setPicking] = useState(false)

  useEffect(() => {
    if (room.archived || !user?.emailVerified || !handle) return
    const fail = () => setFailed(true)
    const stops = [
      watchLastChatPost(
        room.id,
        uid,
        (time) => {
          setState((value) => ({
            ...value,
            postedAt: time?.toMillis() ?? null,
          }))
          setNow(Date.now())
          setLocalPost(0)
        },
        fail,
      ),
      watchChatRestriction(
        uid,
        room.id,
        (mute) => {
          setState((value) => ({ ...value, mute }))
          setNow(Date.now())
        },
        fail,
      ),
      watchChatRestriction(
        uid,
        undefined,
        (ban) => {
          setState((value) => ({ ...value, ban }))
          setNow(Date.now())
        },
        fail,
      ),
    ]
    return () => {
      stops.forEach((stop) => stop())
    }
  }, [room.id, room.archived, uid, user?.emailVerified, handle])

  const cooldownUntil =
    Math.max(state.postedAt ?? 0, localPost) + room.slow_mode_seconds * 1000
  const remaining = Math.max(0, Math.ceil((cooldownUntil - now) / 1000))
  const muted = active(state.mute, now)
  const banned = active(state.ban, now)
  const expires =
    remaining > 0 ||
    (muted && !!state.mute?.ends_at) ||
    (banned && !!state.ban?.ends_at)
  useEffect(() => {
    if (!expires) return
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [expires])

  if (room.archived)
    return (
      <p className="rounded-xl bg-surface-2 px-4 py-3 text-fg-muted">
        This room is archived. You can still read its messages.
      </p>
    )
  if (postingOff) return <CompanyOffNote />
  if (!user?.emailVerified)
    return (
      <p className="rounded-xl bg-surface-2 px-4 py-3">
        Confirm your email before posting.{' '}
        <Link to="/settings" className={textLink}>
          Email settings
        </Link>
      </p>
    )
  if (handle === null && user)
    return (
      <UsernamePrompt
        action="post"
        email={user.email}
        displayName={user.displayName}
        avatarUrl={user.avatarUrl}
        loadError=""
        onDone={(profile) => onHandle?.(profile.handle)}
      />
    )
  if (failed)
    return (
      <p role="alert" className="text-danger-text">
        Could not check your posting access. Reload to try again.
      </p>
    )
  if (
    handle === undefined ||
    state.postedAt === undefined ||
    state.ban === undefined ||
    state.mute === undefined
  )
    return (
      <p role="status" className="text-fg-muted">
        Checking posting access…
      </p>
    )
  const blocked = banned ? state.ban : muted ? state.mute : null
  if (blocked)
    return (
      <p className="rounded-xl bg-surface-2 px-4 py-3">
        {banned
          ? 'You are banned from posting in chat.'
          : 'You are muted in this room.'}{' '}
        {blocked.ends_at && (
          <>
            Posting opens again{' '}
            <time dateTime={blocked.ends_at.toDate().toISOString()}>
              {blocked.ends_at.toDate().toLocaleString()}
            </time>
            .
          </>
        )}
      </p>
    )

  const count = Array.from(trimChatText(text)).length
  const canSend =
    !sending &&
    remaining === 0 &&
    count > 0 &&
    count <= MAX_MESSAGE_LENGTH &&
    catalog !== null

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSend || !handle || !catalog) return
    const message = trimChatText(text)
    setError('')
    setNotice('')
    setSending(true)
    const sentAt = Date.now()
    try {
      await postChatMessage(
        room.id,
        uid,
        handle,
        message,
        chatItemRefs(message, new Set(catalog.keys())),
      )
      setText('')
      setLocalPost(sentAt)
      setNow(Date.now())
      setNotice('Message sent.')
    } catch {
      setError(
        'Could not send the message. Check your posting access and try again.',
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <form
      onSubmit={send}
      className="room-composer shrink-0 space-y-2 border-t border-line pt-3 md:grid md:grid-cols-[minmax(0,1fr)_auto] md:gap-x-3 md:gap-y-1 md:space-y-0 md:border-t-0 md:pt-0"
    >
      <label
        htmlFor="room-message"
        className="block font-medium md:col-start-1 md:row-start-1"
      >
        Message
      </label>
      <textarea
        id="room-message"
        className={`${inputClass(count > MAX_MESSAGE_LENGTH)} min-h-20 resize-y py-2.5 md:col-start-1 md:row-start-2 md:min-h-16`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={MAX_MESSAGE_LENGTH * 2}
        aria-describedby="room-count room-slow-mode"
        aria-invalid={count > MAX_MESSAGE_LENGTH}
        disabled={sending}
        rows={2}
      />
      <div className="room-composer-controls flex flex-wrap items-center justify-between gap-2 md:contents">
        <div className="flex min-w-0 flex-wrap gap-x-3 text-xs text-fg-muted md:col-start-2 md:row-start-1 md:justify-end md:self-end">
          <span
            id="room-count"
            className={
              count > MAX_MESSAGE_LENGTH ? 'text-danger-text' : undefined
            }
          >
            {count} / {MAX_MESSAGE_LENGTH}
          </span>
          <span id="room-slow-mode">
            {remaining > 0
              ? `You can post in ${remaining}s`
              : room.slow_mode_seconds > 0
                ? `Slow mode · ${room.slow_mode_seconds}s between posts`
                : 'Slow mode off'}
          </span>
        </div>
        <div className="room-composer-actions flex shrink-0 items-center gap-2 md:col-start-2 md:row-start-2 md:justify-end md:self-end">
          <button
            type="button"
            className={secondaryButton}
            disabled={sending || catalog === null}
            onClick={() => setPicking(true)}
          >
            <Share2 className="size-4" aria-hidden="true" />
            <span className="sm:hidden">Share</span>
            <span className="hidden sm:inline">Share skill or agent</span>
          </button>
          <button type="submit" className={primaryButton} disabled={!canSend}>
            <Send className="size-4" aria-hidden="true" />
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
      {picking && catalog && (
        <ChatSharePicker
          items={catalog}
          close={() => setPicking(false)}
          pick={(item) => {
            const next = appendChatItemLink(text, item)
            const shared = chatItemRefs(next, new Set(catalog.keys()))
            if (
              shared.length > MAX_CHAT_ITEMS ||
              (shared.length === MAX_CHAT_ITEMS &&
                !shared.some((ref) => chatItemKey(ref) === chatItemKey(item)))
            ) {
              setError(`A message can hold up to ${MAX_CHAT_ITEMS} cards.`)
            } else {
              setError('')
              setText(next)
            }
            setPicking(false)
          }}
        />
      )}
      {count > MAX_MESSAGE_LENGTH && (
        <p className="text-danger-text md:col-span-full">
          Shorten your message to {MAX_MESSAGE_LENGTH} characters.
        </p>
      )}
      {error && (
        <p className="text-danger-text md:col-span-full" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="sr-only">
          {notice}
        </p>
      )}
    </form>
  )
}
