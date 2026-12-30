import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
} from 'firebase/firestore'
import {
  CHAT_DEFAULTS,
  CHAT_PAGE_SIZE,
  PREMADE_ROOMS,
  type ChatItemRef,
  type ChatReportReason,
  type ChatSettings,
  trimChatText,
} from '@/lib/chat'
import { getFirebaseServices } from '@/lib/firebase'

export interface ChatRoom {
  id: string
  name: string
  description: string
  kind: 'premade' | 'custom'
  visibility: 'public' | 'followers'
  owner_uid: string | null
  slow_mode_seconds: number
  created_at: Timestamp
  created_by: string
  archived: boolean
}

export interface ChatMessage {
  id: string
  author_uid: string
  author_handle: string
  text: string
  items: ChatItemRef[]
  created_at: Timestamp
  deleted: boolean
}

export type ChatRestriction = { ends_at: Timestamp | null }
export type ChatCursor = QueryDocumentSnapshot
export type ChatMessagePage = {
  messages: ChatMessage[]
  cursor: ChatCursor | null
}

function roomRef(id: string) {
  return doc(getFirebaseServices().db, 'chat_rooms', id)
}

function messageRef(roomId: string, id: string) {
  return doc(roomRef(roomId), 'messages', id)
}

function settingsRef() {
  return doc(getFirebaseServices().db, 'chat_settings', 'current')
}

function blocksRef(uid: string) {
  return collection(getFirebaseServices().db, 'users', uid, 'chat_blocks')
}

function restrictionRef(uid: string, roomId?: string) {
  return roomId
    ? doc(roomRef(roomId), 'mutes', uid)
    : doc(getFirebaseServices().db, 'chat_bans', uid)
}

export async function listChatRooms(): Promise<ChatRoom[]> {
  const { db } = getFirebaseServices()
  const rooms = collection(db, 'chat_rooms')
  const constraints = [
    where('kind', '==', 'premade'),
    where('visibility', '==', 'public'),
    orderBy(documentId()),
    limit(CHAT_PAGE_SIZE),
  ]
  const result: ChatRoom[] = []
  let cursor: ChatCursor | undefined
  do {
    const page = await getDocsFromServer(
      query(rooms, ...constraints, ...(cursor ? [startAfter(cursor)] : [])),
    )
    result.push(
      ...page.docs.map((row) => ({ ...row.data(), id: row.id }) as ChatRoom),
    )
    cursor = page.size === CHAT_PAGE_SIZE ? page.docs.at(-1) : undefined
  } while (cursor)
  const order = new Map<string, number>(
    PREMADE_ROOMS.map(({ id }, index) => [id, index]),
  )
  return result.sort(
    (a, b) =>
      (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity) ||
      a.name.localeCompare(b.name),
  )
}

export function watchChatRoom(
  id: string,
  show: (room: ChatRoom | null) => void,
  fail: () => void,
) {
  return onSnapshot(
    roomRef(id),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.metadata.fromCache)
        show(
          snap.exists() ? ({ ...snap.data(), id: snap.id } as ChatRoom) : null,
        )
    },
    fail,
  )
}

// A document cursor also disambiguates messages with identical timestamps.
function messagePage(roomId: string, cursor?: ChatCursor) {
  return query(
    collection(roomRef(roomId), 'messages'),
    orderBy('created_at', 'desc'),
    limit(CHAT_PAGE_SIZE),
    ...(cursor ? [startAfter(cursor)] : []),
  )
}

function showPage(docs: ChatCursor[]): ChatMessagePage {
  return {
    messages: docs.map((row) => ({ ...row.data(), id: row.id }) as ChatMessage),
    cursor: docs.length === CHAT_PAGE_SIZE ? docs.at(-1)! : null,
  }
}

export function watchChatMessages(
  roomId: string,
  show: (page: ChatMessagePage) => void,
  fail: () => void,
) {
  return onSnapshot(
    messagePage(roomId),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites)
        show(showPage(snap.docs))
    },
    fail,
  )
}

export async function loadOlderChatMessages(
  roomId: string,
  cursor: ChatCursor,
) {
  return showPage((await getDocsFromServer(messagePage(roomId, cursor))).docs)
}

function rateRef(roomId: string, uid: string) {
  return doc(roomRef(roomId), 'rate_limits', uid)
}

export function watchLastChatPost(
  roomId: string,
  uid: string,
  show: (time: Timestamp | null) => void,
  fail: () => void,
) {
  return onSnapshot(
    rateRef(roomId, uid),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites)
        show(snap.get('last_post_at') ?? null)
    },
    fail,
  )
}

export function watchChatRestriction(
  uid: string,
  roomId: string | undefined,
  show: (restriction: ChatRestriction | null) => void,
  fail: () => void,
) {
  return onSnapshot(
    restrictionRef(uid, roomId),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites)
        show(snap.exists() ? (snap.data() as ChatRestriction) : null)
    },
    fail,
  )
}

export async function postChatMessage(
  roomId: string,
  uid: string,
  handle: string,
  text: string,
  items: ChatItemRef[],
) {
  const room = roomRef(roomId)
  const message = doc(collection(room, 'messages'))
  const batch = writeBatch(room.firestore)
  batch.set(message, {
    author_uid: uid,
    author_handle: handle,
    text,
    items,
    created_at: serverTimestamp(),
    deleted: false,
  })
  batch.set(rateRef(roomId, uid), {
    last_message_id: message.id,
    last_post_at: serverTimestamp(),
  })
  await batch.commit()
}

export function deleteChatMessage(roomId: string, messageId: string) {
  return updateDoc(messageRef(roomId, messageId), {
    deleted: true,
    text: '',
    items: [],
  })
}

export function watchChatBlocks(
  uid: string,
  show: (uids: string[]) => void,
  fail: () => void,
) {
  return onSnapshot(
    blocksRef(uid),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.metadata.fromCache) show(snap.docs.map((row) => row.id))
    },
    fail,
  )
}

export function setChatBlock(uid: string, blocked: string, block: boolean) {
  const ref = doc(blocksRef(uid), blocked)
  // Blocking also removes the blocked user as a follower (or their pending
  // request); the rules refuse a block that leaves the follow in place. It
  // removes your own follow of them too (README section 4, 2026-12-28).
  const follow = doc(ref.firestore, 'users', uid, 'followers', blocked)
  const following = doc(ref.firestore, 'users', blocked, 'followers', uid)
  return block
    ? runTransaction(ref.firestore, async (tx) => {
        if (!(await tx.get(ref)).exists())
          tx.set(ref, { created_at: serverTimestamp() })
        tx.delete(follow)
        tx.delete(following)
      })
    : deleteDoc(ref)
}

export async function reportChatMessage(
  roomId: string,
  messageId: string,
  uid: string,
  reason: ChatReportReason,
  note: string,
) {
  const ref = doc(messageRef(roomId, messageId), 'chat_reports', uid)
  return runTransaction(ref.firestore, async (tx) => {
    if ((await tx.get(ref)).exists()) return false
    tx.set(ref, {
      reason,
      note: trimChatText(note) || null,
      created_at: serverTimestamp(),
      dismissed: false,
    })
    return true
  })
}

export async function getChatSettings(): Promise<ChatSettings> {
  return (
    ((await getDocFromServer(settingsRef())).data() as
      ChatSettings | undefined) ?? CHAT_DEFAULTS
  )
}

export function saveChatSettings(settings: ChatSettings) {
  return setDoc(settingsRef(), settings)
}

export async function seedChatRooms(uid: string) {
  const refs = PREMADE_ROOMS.map(({ id }) => roomRef(id))
  await runTransaction(refs[0].firestore, async (tx) => {
    const [settings, ...rooms] = await Promise.all([
      tx.get(settingsRef()),
      ...refs.map((ref) => tx.get(ref)),
    ])
    const seconds =
      settings.get('default_slow_mode_seconds') ??
      CHAT_DEFAULTS.default_slow_mode_seconds
    for (const [index, snap] of rooms.entries()) {
      if (snap.exists()) continue
      const { name, description } = PREMADE_ROOMS[index]
      tx.set(snap.ref, {
        name,
        description,
        kind: 'premade',
        visibility: 'public',
        owner_uid: null,
        slow_mode_seconds: seconds,
        created_at: serverTimestamp(),
        created_by: uid,
        archived: false,
      })
    }
  })
}

export function updateChatRoom(
  roomId: string,
  change: Partial<Pick<ChatRoom, 'slow_mode_seconds' | 'archived'>>,
) {
  return updateDoc(roomRef(roomId), change)
}

export function setChatRestriction(
  admin: string,
  uid: string,
  endsAt: Date | null,
  roomId?: string,
) {
  return setDoc(restrictionRef(uid, roomId), {
    ends_at: endsAt ? Timestamp.fromDate(endsAt) : null,
    created_at: serverTimestamp(),
    created_by: admin,
  })
}

export function liftChatRestriction(uid: string, roomId?: string) {
  return deleteDoc(restrictionRef(uid, roomId))
}

export interface ChatRestrictionRow {
  uid: string
  /** Room id for a mute, null for a chat-wide ban. */
  roomId: string | null
  ends_at: Timestamp | null
  created_at: Timestamp
  created_by: string
  handle: string | null
  createdByHandle: string | null
}

async function handlesFor(uids: string[]) {
  const { db } = getFirebaseServices()
  const handles = new Map<string, string | null>()
  await Promise.all(
    [...new Set(uids)].map(async (uid) => {
      try {
        const snap = await getDocFromServer(doc(db, 'users', uid))
        handles.set(uid, (snap.get('handle') as string | undefined) ?? null)
      } catch {
        handles.set(uid, null)
      }
    }),
  )
  return handles
}

async function restrictionPage(
  source: ReturnType<typeof collection> | ReturnType<typeof collectionGroup>,
  roomOf: (row: QueryDocumentSnapshot) => string | null,
  cursor?: ChatCursor,
) {
  const snap = await getDocsFromServer(
    query(
      source,
      limit(CHAT_PAGE_SIZE),
      ...(cursor ? [startAfter(cursor)] : []),
    ),
  )
  const handles = await handlesFor(
    snap.docs.flatMap((row) => [row.id, row.get('created_by') as string]),
  )
  return {
    rows: snap.docs.map((row): ChatRestrictionRow => ({
      uid: row.id,
      roomId: roomOf(row),
      ends_at: row.get('ends_at') ?? null,
      created_at: row.get('created_at'),
      created_by: row.get('created_by'),
      handle: handles.get(row.id) ?? null,
      createdByHandle: handles.get(row.get('created_by')) ?? null,
    })),
    cursor: snap.size === CHAT_PAGE_SIZE ? snap.docs.at(-1)! : null,
  }
}

export function listChatBans(cursor?: ChatCursor) {
  return restrictionPage(
    collection(getFirebaseServices().db, 'chat_bans'),
    () => null,
    cursor,
  )
}

export function listChatMutes(cursor?: ChatCursor) {
  return restrictionPage(
    collectionGroup(getFirebaseServices().db, 'mutes'),
    (row) => row.ref.parent.parent!.id,
    cursor,
  )
}

export interface ChatReport {
  roomId: string
  messageId: string
  reporterUid: string
  reason: ChatReportReason
  note: string | null
  created_at: Timestamp
  message: ChatMessage | null
}

export async function listChatReports(cursor?: ChatCursor) {
  const { db } = getFirebaseServices()
  const snap = await getDocsFromServer(
    query(
      collectionGroup(db, 'chat_reports'),
      where('dismissed', '==', false),
      orderBy('created_at', 'desc'),
      limit(CHAT_PAGE_SIZE),
      ...(cursor ? [startAfter(cursor)] : []),
    ),
  )
  const messages = new Map<string, Promise<ChatMessage | null>>()
  const reports = await Promise.all(
    snap.docs.map(async (row): Promise<ChatReport> => {
      const parent = row.ref.parent.parent!
      const roomId = parent.parent.parent!.id
      let message = messages.get(parent.path)
      if (!message) {
        message = getDocFromServer(parent).then((snap) =>
          snap.exists()
            ? ({ ...snap.data(), id: snap.id } as ChatMessage)
            : null,
        )
        messages.set(parent.path, message)
      }
      const { reason, note, created_at } = row.data()
      return {
        roomId,
        messageId: parent.id,
        reporterUid: row.id,
        reason,
        note,
        created_at,
        message: await message,
      }
    }),
  )
  return {
    reports,
    cursor: snap.size === CHAT_PAGE_SIZE ? snap.docs.at(-1)! : null,
  }
}

export function dismissChatReport({
  roomId,
  messageId,
  reporterUid,
}: ChatReport) {
  return updateDoc(
    doc(messageRef(roomId, messageId), 'chat_reports', reporterUid),
    { dismissed: true },
  )
}
