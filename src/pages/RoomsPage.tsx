import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, MessageCircle } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { ChatBlocks } from '@/components/chat/ChatBlocks'
import { isOfficialAccount } from '@/lib/blockedUsers'
import { ChatComposer } from '@/components/chat/ChatComposer'
import { ChatMessageRow } from '@/components/chat/ChatMessageRow'
import { useRoomViewport } from '@/components/chat/useRoomViewport'
import {
  MessageActionDialog,
  type MessageAction,
} from '@/components/chat/MessageActionDialog'
import { PageShell } from '@/components/PageShell'
import RequireAccount from '@/components/RequireAccount'
import { secondaryButton, textLink } from '@/components/studio/parts'
import { chatItemKey } from '@/lib/chat'
import { loadHomeSources } from '@/lib/homeData'
import {
  agentItem,
  councilItem,
  skillItem,
  type HomeItem,
} from '@/lib/homeFeed'
import { Link, useRoute } from '@/router/Router'
import { isCurrentUserAdmin } from '@/services/agents'
import {
  listChatRooms,
  loadOlderChatMessages,
  watchChatBlocks,
  watchChatMessages,
  watchChatRoom,
  type ChatMessage,
  type ChatCursor,
  type ChatMessagePage,
  type ChatRoom,
} from '@/services/chat'
import { getProfile } from '@/services/profiles'

const EMPTY_CATALOG = new Map<string, HomeItem>()

export default function RoomsPage() {
  const { route } = useRoute()
  const { user } = useAuth()
  const id = route.params.id
  return (
    <RequireAccount
      title="Rooms"
      purpose="Join conversations and share AgentLemon agents, skills, and councils with other members."
      reason="Sign in to browse rooms."
      promptOnArrival={false}
      width="expanded"
    >
      {user &&
        (id ? (
          <RoomPage key={`${user.uid}:${id}`} id={id} uid={user.uid} />
        ) : (
          <RoomList key={user.uid} />
        ))}
    </RequireAccount>
  )
}

function RoomList() {
  const [rooms, setRooms] = useState<ChatRoom[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    listChatRooms()
      .then((rooms) => {
        if (active) setRooms(rooms.filter((room) => !room.archived))
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [])
  return (
    <PageShell title="Rooms" width="expanded">
      <p className="text-fg-muted">Pick a room to join the conversation.</p>
      {failed ? (
        <p role="alert" className="mt-4 text-danger-text">
          Could not load rooms. Reload to try again.
        </p>
      ) : !rooms ? (
        <p role="status" className="mt-4">
          Loading rooms…
        </p>
      ) : rooms.length === 0 ? (
        <p className="mt-4">There are no open rooms yet.</p>
      ) : (
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))]">
          {rooms.map((room) => (
            <li key={room.id}>
              <Link
                to={`/rooms/${room.id}`}
                className="group flex h-full items-start gap-3 rounded-2xl border border-line bg-surface p-4 transition hover:bg-surface-2 md:grid md:grid-cols-[auto_minmax(0,1fr)_auto] md:grid-rows-[auto_1fr] md:items-center md:p-5"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-surface-2 text-accent-fg md:size-10">
                  <MessageCircle
                    className="size-4 md:size-5"
                    aria-hidden="true"
                  />
                </span>
                <div className="min-w-0 flex-1 break-words md:contents">
                  <h2 className="font-semibold md:[overflow-wrap:anywhere] md:text-lg">
                    {room.name}
                  </h2>
                  <p className="mt-1 text-fg-muted md:col-span-full md:row-start-2 md:mt-0 md:self-start md:[overflow-wrap:anywhere]">
                    {room.description}
                  </p>
                </div>
                <ArrowUpRight
                  aria-hidden="true"
                  className="mt-1 size-4 shrink-0 text-fg-muted group-hover:text-accent-fg md:mt-0"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  )
}

function RoomPage({ id, uid }: { id: string; uid: string }) {
  const [room, setRoom] = useState<ChatRoom | null>()
  const [failed, setFailed] = useState(false)
  useEffect(() => watchChatRoom(id, setRoom, () => setFailed(true)), [id])
  const allRooms = (
    <Link
      to="/rooms"
      className={`${textLink} inline-flex items-center gap-1.5`}
    >
      <ArrowLeft className="size-4" aria-hidden="true" /> All rooms
    </Link>
  )
  return (
    <PageShell
      title={room?.name ?? 'Room'}
      titleAction={
        <div className="hidden shrink-0 self-center md:block">{allRooms}</div>
      }
      width="expanded"
      bare
      compact
    >
      <div className="md:hidden">{allRooms}</div>
      {failed ? (
        <p role="alert" className="mt-3 text-danger-text">
          Could not open this room. Reload to try again.
        </p>
      ) : room === undefined ? (
        <p role="status" className="mt-3">
          Loading room…
        </p>
      ) : !room ? (
        <p className="mt-3">This room could not be found.</p>
      ) : (
        <RoomThread room={room} uid={uid} />
      )}
    </PageShell>
  )
}

type History = {
  live: ChatMessagePage | null
  older: ChatMessage[]
  cursor?: ChatCursor | null
}

function orderedMessages(history: History) {
  const messages = new Map(
    history.older.map((message) => [message.id, message]),
  )
  for (const message of history.live?.messages ?? [])
    messages.set(message.id, message)
  return [...messages.values()].sort(
    (a, b) =>
      a.created_at.seconds - b.created_at.seconds ||
      a.created_at.nanoseconds - b.created_at.nanoseconds ||
      (a.id < b.id ? -1 : 1),
  )
}

function RoomThread({ room, uid }: { room: ChatRoom; uid: string }) {
  const [history, setHistory] = useState<History>({ live: null, older: [] })
  const [blocked, setBlocked] = useState<string[] | null>(null)
  const [blocksOpen, setBlocksOpen] = useState(false)
  const [catalog, setCatalog] = useState<Map<string, HomeItem> | null>(null)
  const [handle, setHandle] = useState<string | null>()
  const [profileError, setProfileError] = useState(false)
  const [admin, setAdmin] = useState(false)
  const [failed, setFailed] = useState(false)
  const [olderBusy, setOlderBusy] = useState(false)
  const [olderError, setOlderError] = useState(false)
  const [notice, setNotice] = useState('')
  const [action, setAction] = useState<{
    type: MessageAction
    message: ChatMessage
    trigger: HTMLButtonElement
  } | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const thread = useRoomViewport(scroll)
  const scrollOnUpdate = useRef<'end' | 'preserve' | null>('end')
  const beforePrepend = useRef(0)
  const paginating = useRef(false)
  const blockButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let active = true
    const fail = () => setFailed(true)
    const unwatchBlocks = watchChatBlocks(uid, setBlocked, fail)
    const unwatchMessages = watchChatMessages(
      room.id,
      (live) => {
        const element = scroll.current
        if (
          scrollOnUpdate.current !== 'preserve' &&
          element &&
          element.scrollHeight - element.scrollTop - element.clientHeight < 48
        )
          scrollOnUpdate.current = 'end'
        setHistory((current) => {
          if (!paginating.current && current.cursor === undefined)
            return { ...current, live }
          // Keep the tail of the live window connected to the loaded history as new messages arrive.
          const nextIds = new Set(live.messages.map(({ id }) => id))
          const older = new Map(
            current.older.map((message) => [message.id, message]),
          )
          for (const message of current.live?.messages ?? []) {
            if (!nextIds.has(message.id)) older.set(message.id, message)
          }
          return { ...current, live, older: [...older.values()] }
        })
      },
      fail,
    )
    void getProfile(uid).then(
      (profile) => {
        if (active) setHandle(profile?.handle ?? null)
      },
      () => {
        if (active) setProfileError(true)
      },
    )
    void isCurrentUserAdmin().then(
      (value) => {
        if (active) setAdmin(value)
      },
      () => {},
    )
    void loadHomeSources().then(({ agents, skills, councils }) => {
      if (active)
        setCatalog(
          new Map(
            [
              ...agents.map(agentItem),
              ...skills.map(skillItem),
              ...councils.map(councilItem),
            ].map((item) => [chatItemKey(item), item]),
          ),
        )
    })
    return () => {
      active = false
      unwatchBlocks()
      unwatchMessages()
    }
  }, [room.id, uid])

  const messages = useMemo(() => {
    const ignored = new Set(blocked)
    return blocked === null || failed
      ? []
      : orderedMessages(history).filter(
          (message) =>
            !ignored.has(message.author_uid) ||
            // A block on the official account is ignored everywhere.
            isOfficialAccount({
              uid: message.author_uid,
              handle: message.author_handle,
            }),
        )
  }, [blocked, failed, history])
  const cursor =
    history.cursor === undefined ? history.live?.cursor : history.cursor

  useLayoutEffect(() => {
    const element = scroll.current
    if (!element || !history.live || blocked === null) return
    if (scrollOnUpdate.current === 'end')
      element.scrollTop = element.scrollHeight
    if (scrollOnUpdate.current === 'preserve')
      element.scrollTop += element.scrollHeight - beforePrepend.current
    scrollOnUpdate.current = null
  }, [blocked, history, catalog])

  useLayoutEffect(() => {
    const element = scroll.current
    if (!element) return
    let previousHeight = element.clientHeight
    const observer = new ResizeObserver(() => {
      const height = element.clientHeight
      if (height === previousHeight) return
      // The composer can take more room once posting access finishes loading.
      if (element.scrollHeight - element.scrollTop - previousHeight < 48)
        element.scrollTop = element.scrollHeight
      previousHeight = height
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  async function loadOlder() {
    if (!cursor || paginating.current) return
    paginating.current = true
    setOlderBusy(true)
    setOlderError(false)
    try {
      const page = await loadOlderChatMessages(room.id, cursor)
      beforePrepend.current = scroll.current?.scrollHeight ?? 0
      scrollOnUpdate.current = 'preserve'
      setHistory((current) => {
        const older = new Map(
          current.older.map((message) => [message.id, message]),
        )
        for (const message of page.messages) older.set(message.id, message)
        return { ...current, older: [...older.values()], cursor: page.cursor }
      })
    } catch {
      setOlderError(true)
    } finally {
      setOlderBusy(false)
      paginating.current = false
    }
  }

  function closeAction() {
    const trigger = action?.trigger
    setAction(null)
    requestAnimationFrame(() =>
      (trigger?.isConnected ? trigger : blockButton.current)?.focus(),
    )
  }

  function actionDone(note: string) {
    if (action?.type === 'delete') {
      const redact = (message: ChatMessage) =>
        message.id === action.message.id
          ? { ...message, deleted: true, text: '', items: [] }
          : message
      setHistory((current) => ({
        ...current,
        older: current.older.map(redact),
        live: current.live && {
          ...current.live,
          messages: current.live.messages.map(redact),
        },
      }))
    }
    setNotice(note)
    closeAction()
  }

  return (
    <div
      ref={thread}
      className="room-thread mt-4 flex flex-col gap-3 md:mt-3 md:gap-2"
    >
      <div className="room-toolbar flex shrink-0 flex-wrap items-start justify-between gap-2 md:items-center">
        <p className="max-w-prose text-fg-muted">{room.description}</p>
        <button
          type="button"
          ref={blockButton}
          className={`${secondaryButton} md:h-9`}
          disabled={blocked === null || failed}
          onClick={() => setBlocksOpen(true)}
        >
          Blocked users
        </button>
      </div>
      {failed ? (
        <p role="alert" className="text-danger-text">
          Could not read this conversation. Reload to try again.
        </p>
      ) : (
        <>
          <div
            ref={scroll}
            data-chat-scroller
            className="room-messages overflow-y-auto overscroll-contain rounded-xl border border-line bg-surface max-sm:-mx-3 max-sm:rounded-none max-sm:border-x-0"
            aria-label="Conversation"
            tabIndex={0}
          >
            <div className="p-2 sm:p-3">
              {cursor && (
                <div className="flex justify-center pb-2">
                  <button
                    type="button"
                    className={secondaryButton}
                    disabled={olderBusy}
                    onClick={() => void loadOlder()}
                  >
                    {olderBusy ? 'Loading…' : 'Load older'}
                  </button>
                </div>
              )}
              {olderError && (
                <p role="alert" className="px-2 text-danger-text">
                  Could not load older messages. Try again.
                </p>
              )}
              {history.live === null || blocked === null ? (
                <p role="status" className="p-3 text-fg-muted">
                  Loading messages…
                </p>
              ) : !messages.length ? (
                <p className="p-3 text-fg-muted">
                  {history.live.messages.length || history.older.length
                    ? 'No visible messages.'
                    : 'No messages yet.'}
                </p>
              ) : (
                <ol
                  aria-label="Messages, oldest to newest"
                  className="divide-y divide-line"
                >
                  {messages.map((message) => (
                    <ChatMessageRow
                      key={message.id}
                      message={message}
                      uid={uid}
                      admin={admin}
                      catalog={catalog ?? EMPTY_CATALOG}
                      act={(type, trigger) => {
                        setNotice('')
                        setAction({ type, message, trigger })
                      }}
                    />
                  ))}
                </ol>
              )}
            </div>
          </div>
          {profileError ? (
            <p role="alert" className="text-danger-text">
              Could not load your profile. Reload to post.
            </p>
          ) : (
            <ChatComposer
              room={room}
              uid={uid}
              handle={handle}
              onHandle={setHandle}
              catalog={catalog}
            />
          )}
        </>
      )}
      {notice && (
        <p role="status" className="text-fg-muted">
          {notice}
        </p>
      )}
      {blocksOpen && blocked && (
        <ChatBlocks
          uid={uid}
          blocked={blocked}
          close={() => setBlocksOpen(false)}
        />
      )}
      {action && (
        <MessageActionDialog
          action={action.type}
          roomId={room.id}
          message={action.message}
          uid={uid}
          close={closeAction}
          done={actionDone}
        />
      )}
    </div>
  )
}
