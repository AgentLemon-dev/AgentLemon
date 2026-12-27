import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { CHAT_DEFAULTS } from '../src/lib/chat'

const room = 'chat_rooms/general'
const otherRoom = 'chat_rooms/study'
const settings = 'chat_settings/current'
const autoId = (db: Firestore, path = room) =>
  doc(collection(db, path, 'messages')).id
const message = (id: string, path = room) => `${path}/messages/${id}`
const rate = (uid: string, path = room) => `${path}/rate_limits/${uid}`
const mute = (uid: string, path = room) => `${path}/mutes/${uid}`
const ban = (uid: string) => `chat_bans/${uid}`
const softDelete = { deleted: true, text: '', items: [] }
const roomData = {
  name: 'General',
  description: 'Say hello.',
  kind: 'premade',
  visibility: 'public',
  owner_uid: null,
  slow_mode_seconds: 5,
  created_by: 'chat-admin',
  archived: false,
}
const messageData = (uid: string) => ({
  author_uid: uid,
  author_handle: uid,
  text: 'Hello room',
  items: [],
  created_at: serverTimestamp(),
  deleted: false,
})
const rateData = (id: string) => ({
  last_message_id: id,
  last_post_at: serverTimestamp(),
})
const restriction = (endsAt: Timestamp | null = null) => ({
  ends_at: endsAt,
  created_by: 'chat-admin',
  created_at: serverTimestamp(),
})
const reportData = () => ({
  reason: 'spam',
  note: null,
  created_at: serverTimestamp(),
  dismissed: false,
})

function post(
  db: Firestore,
  uid: string,
  options: { id?: string; path?: string; patch?: Record<string, unknown> } = {},
) {
  const { path = room, id = autoId(db, path), patch = {} } = options
  const batch = writeBatch(db)
  batch.set(doc(db, message(id, path)), { ...messageData(uid), ...patch })
  batch.set(doc(db, rate(uid, path)), rateData(id))
  return batch.commit()
}

function recent(db: Firestore, path = room, max = 50) {
  return query(
    collection(db, path, 'messages'),
    orderBy('created_at', 'desc'),
    limit(max),
  )
}

function rooms(db: Firestore) {
  return query(
    collection(db, 'chat_rooms'),
    where('kind', '==', 'premade'),
    where('visibility', '==', 'public'),
    limit(50),
  )
}

test('phase 1 chat rules', async (t) => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  const user = (uid: string, verified = true) =>
    env.authenticatedContext(uid, { email_verified: verified }).firestore()
  const alice = user('chat-alice')
  const bob = user('chat-bob')
  const admin = user('chat-admin')
  const unverified = user('chat-unverified', false)
  const noUsername = user('chat-no-profile')
  const guest = env.unauthenticatedContext().firestore()
  const id = autoId(alice)
  const target = message(id)
  const stagedRoom = (data: Record<string, unknown> = {}) => ({
    ...roomData,
    ...data,
    created_at: serverTimestamp(),
  })
  try {
    await env.clearFirestore()
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore()
      const batch = writeBatch(db)
      batch.set(doc(db, 'admins/chat-admin'), {})
      for (const uid of [
        'chat-alice',
        'chat-bob',
        'chat-admin',
        'chat-unverified',
      ])
        batch.set(doc(db, `users/${uid}`), {
          handle: uid,
          display_name: uid,
          avatar_url: null,
          created_at: Timestamp.now(),
        })
      batch.set(doc(db, 'chat_rooms/staff'), {
        ...roomData,
        kind: 'custom',
        visibility: 'followers',
        created_at: Timestamp.now(),
      })
      await batch.commit()
    })

    await t.test(
      'rooms and settings validate admin writes and refuse other writes',
      async () => {
        await assertFails(
          setDoc(doc(alice, room), stagedRoom({ created_by: 'chat-alice' })),
        )
        await assertFails(setDoc(doc(alice, settings), CHAT_DEFAULTS))
        await assertSucceeds(setDoc(doc(admin, room), stagedRoom()))
        await assertSucceeds(
          setDoc(doc(admin, otherRoom), stagedRoom({ name: 'Study' })),
        )
        await assertSucceeds(setDoc(doc(admin, settings), CHAT_DEFAULTS))
        await assertSucceeds(getDoc(doc(unverified, settings)))
        await assertSucceeds(
          updateDoc(doc(admin, room), {
            name: 'General chat',
            description: 'Come say hello.',
            slow_mode_seconds: 5,
          }),
        )
        await assertFails(updateDoc(doc(alice, room), { slow_mode_seconds: 0 }))
        await assertFails(
          updateDoc(doc(alice, settings), { follower_threshold: 0 }),
        )
        await assertFails(
          updateDoc(doc(admin, room), { created_by: 'chat-bob' }),
        )
        await assertFails(
          updateDoc(doc(admin, room), { created_at: serverTimestamp() }),
        )
        await assertFails(
          updateDoc(doc(admin, room), { slow_mode_seconds: 3601 }),
        )
        await assertFails(
          updateDoc(doc(admin, room), { description: ' trailing ' }),
        )
        await assertFails(updateDoc(doc(admin, room), { name: 'a'.repeat(81) }))
        await assertFails(updateDoc(doc(admin, room), { archived: 'true' }))
        await assertFails(
          updateDoc(doc(admin, room), { owner_uid: 'chat-admin' }),
        )
        await assertFails(
          setDoc(
            doc(admin, 'chat_rooms/custom'),
            stagedRoom({ kind: 'custom' }),
          ),
        )
        await assertFails(
          setDoc(
            doc(admin, 'chat_rooms/invalid'),
            stagedRoom({ visibility: 'followers' }),
          ),
        )
        await assertFails(
          setDoc(
            doc(admin, 'chat_rooms/archived'),
            stagedRoom({ archived: true }),
          ),
        )
        await assertFails(setDoc(doc(admin, 'chat_rooms/UPPER'), stagedRoom()))
        await assertFails(deleteDoc(doc(admin, room)))
        await assertFails(deleteDoc(doc(admin, settings)))
        await assertFails(
          setDoc(doc(admin, 'chat_settings/other'), CHAT_DEFAULTS),
        )
        for (const patch of [
          { follower_threshold: 1.5 },
          { non_public_room_member_cap: 0 },
          { default_slow_mode_seconds: -1 },
          { extra: true },
        ])
          await assertFails(updateDoc(doc(admin, settings), patch))
        await assertSucceeds(
          updateDoc(doc(admin, settings), {
            follower_threshold: 1500,
            non_public_room_member_cap: 500,
            default_slow_mode_seconds: 10,
          }),
        )
      },
    )

    await t.test(
      'posting checks email, username, identity, text, item shapes, room and timestamp',
      async () => {
        await assertFails(post(guest, 'chat-alice'))
        await assertFails(post(unverified, 'chat-unverified'))
        await assertFails(post(noUsername, 'chat-no-profile'))
        await assertFails(
          post(alice, 'chat-alice', { path: 'chat_rooms/missing' }),
        )
        await assertFails(
          post(alice, 'chat-alice', { path: 'chat_rooms/staff' }),
        )
        for (const patch of [
          { author_uid: 'chat-bob' },
          { author_handle: 'chat-bob' },
          { text: 1 },
          { text: '' },
          { text: '   ' },
          { text: '\u00a0untrimmed' },
          { text: 'untrimmed\n' },
          { text: '\u200b' },
          { text: '\u200bhidden edge' },
          { text: 'direction mark\u200f' },
          { text: 'a'.repeat(1001) },
          { text: '😀'.repeat(1001) },
          { created_at: Timestamp.fromMillis(1) },
          { deleted: true },
          { extra: true },
          { items: {} },
          { items: [{ kind: 'bad', id: 'example' }] },
          { items: [{ kind: 'agent', id: '/example' }] },
          { items: [{ kind: 'agent', id: 'a'.repeat(1001) }] },
          { items: [{ kind: 'agent', id: 'example', bad: true }] },
          { items: [{ kind: 'agent', id: 10 }] },
          {
            items: [
              { kind: 'agent', id: 'example' },
              { kind: 'agent', id: 'example' },
            ],
          },
          { items: ['a', 'b', 'c', 'd'].map((id) => ({ kind: 'agent', id })) },
        ])
          await assertFails(post(alice, 'chat-alice', { patch }))
        await assertSucceeds(
          post(alice, 'chat-alice', {
            id,
            patch: {
              text: `A\nline with /agents/${'a'.repeat(200)}`,
              items: [
                { kind: 'agent', id: 'a'.repeat(200) },
                { kind: 'skill', id: 'sample' },
                { kind: 'council', id: 'demo' },
              ],
            },
          }),
        )
        assert.equal(
          (await getDoc(doc(alice, rate('chat-alice')))).get('last_message_id'),
          id,
        )
      },
    )

    await t.test(
      'only signed-in readers can read chat and lists are bounded',
      async () => {
        await assertFails(getDoc(doc(guest, room)))
        await assertFails(getDocs(rooms(guest)))
        await assertFails(getDoc(doc(guest, target)))
        await assertFails(getDocs(recent(guest)))
        await assertFails(getDoc(doc(guest, settings)))
        await assertFails(getDoc(doc(guest, rate('chat-alice'))))
        await assertFails(getDoc(doc(guest, ban('chat-alice'))))
        await assertFails(getDoc(doc(guest, mute('chat-alice'))))
        assert.equal((await assertSucceeds(getDocs(rooms(unverified)))).size, 2)
        await assertSucceeds(getDoc(doc(noUsername, room)))
        await assertFails(getDoc(doc(alice, 'chat_rooms/staff')))
        await assertFails(
          getDocs(query(collection(alice, 'chat_rooms'), limit(50))),
        )
        await assertSucceeds(getDoc(doc(unverified, target)))
        await assertSucceeds(getDocs(recent(noUsername)))
        await assertFails(getDocs(recent(alice, room, 51)))
        await assertFails(getDoc(doc(bob, rate('chat-alice'))))
        await assertFails(
          getDocs(query(collection(alice, room, 'rate_limits'), limit(50))),
        )
      },
    )

    await t.test(
      'slow mode requires a two-way atomic write and is scoped to room and user',
      async () => {
        await assertSucceeds(
          updateDoc(doc(admin, room), { slow_mode_seconds: 3600 }),
        )
        await assertFails(post(alice, 'chat-alice'))
        await assertFails(deleteDoc(doc(alice, rate('chat-alice'))))
        await assertSucceeds(post(alice, 'chat-alice', { path: otherRoom }))
        await assertSucceeds(post(bob, 'chat-bob'))
        await assertSucceeds(
          updateDoc(doc(admin, room), { slow_mode_seconds: 0 }),
        )
        const first = autoId(alice)
        const second = autoId(alice)
        await assertFails(
          setDoc(doc(alice, message(first)), messageData('chat-alice')),
        )
        await assertFails(
          setDoc(doc(alice, rate('chat-alice')), rateData(first)),
        )
        await assertFails(setDoc(doc(alice, rate('chat-alice')), rateData(id)))
        const batch = writeBatch(alice)
        batch.set(doc(alice, message(first)), messageData('chat-alice'))
        batch.set(doc(alice, message(second)), messageData('chat-alice'))
        batch.set(doc(alice, rate('chat-alice')), rateData(first))
        await assertFails(batch.commit())
        await assertSucceeds(post(alice, 'chat-alice', { id: first }))
        await assertSucceeds(
          post(alice, 'chat-alice', { patch: { text: '😀'.repeat(1000) } }),
        )
        await assertSucceeds(
          updateDoc(doc(admin, room), { slow_mode_seconds: 5 }),
        )
        await env.withSecurityRulesDisabled((ctx) =>
          updateDoc(doc(ctx.firestore(), rate('chat-alice')), {
            last_post_at: Timestamp.fromMillis(Date.now() - 6000),
          }),
        )
        await assertSucceeds(post(alice, 'chat-alice'))
        await assertSucceeds(
          updateDoc(doc(admin, room), { slow_mode_seconds: 0 }),
        )
        await assertSucceeds(
          updateDoc(doc(admin, otherRoom), { slow_mode_seconds: 0 }),
        )
      },
    )

    await t.test('archives stay readable and deny new posts', async () => {
      await assertFails(updateDoc(doc(alice, room), { archived: true }))
      await assertSucceeds(updateDoc(doc(admin, room), { archived: true }))
      await assertSucceeds(getDocs(recent(alice)))
      await assertFails(post(alice, 'chat-alice'))
      await assertSucceeds(updateDoc(doc(admin, room), { archived: false }))
    })

    await t.test(
      'admin bans and room mutes accept finite and indefinite restrictions',
      async () => {
        const muteDoc = doc(admin, mute('chat-alice'))
        const banDoc = doc(admin, ban('chat-alice'))
        const future = Timestamp.fromMillis(Date.now() + 60000)
        const expired = Timestamp.fromMillis(1)
        await assertFails(setDoc(doc(alice, mute('chat-bob')), restriction()))
        await assertFails(setDoc(doc(alice, ban('chat-bob')), restriction()))
        await assertFails(
          setDoc(
            doc(admin, mute('chat-alice', 'chat_rooms/missing')),
            restriction(),
          ),
        )
        await assertFails(setDoc(muteDoc, restriction(expired)))
        await assertFails(
          setDoc(banDoc, { ...restriction(), created_by: 'chat-bob' }),
        )
        await assertFails(
          setDoc(banDoc, { ...restriction(), ends_at: 'tomorrow' }),
        )
        await assertSucceeds(setDoc(muteDoc, restriction(future)))
        await assertSucceeds(getDoc(doc(alice, mute('chat-alice'))))
        await assertFails(getDoc(doc(bob, mute('chat-alice'))))
        await assertFails(post(alice, 'chat-alice'))
        await assertSucceeds(post(alice, 'chat-alice', { path: otherRoom }))
        await assertSucceeds(setDoc(banDoc, restriction()))
        await assertSucceeds(getDoc(doc(alice, ban('chat-alice'))))
        await assertFails(getDoc(doc(bob, ban('chat-alice'))))
        await assertFails(post(alice, 'chat-alice', { path: otherRoom }))
        await assertFails(deleteDoc(doc(alice, ban('chat-alice'))))
        await assertFails(deleteDoc(doc(alice, mute('chat-alice'))))
        await env.withSecurityRulesDisabled(async (ctx) => {
          const db = ctx.firestore()
          await updateDoc(doc(db, ban('chat-alice')), { ends_at: expired })
          await updateDoc(doc(db, mute('chat-alice')), { ends_at: expired })
        })
        await assertSucceeds(post(alice, 'chat-alice'))
        await assertSucceeds(deleteDoc(banDoc))
        await assertSucceeds(deleteDoc(muteDoc))
      },
    )

    await t.test(
      'only admins list bans and mutes, in bounded pages',
      async () => {
        const muteDoc = doc(admin, mute('chat-alice'))
        const banDoc = doc(admin, ban('chat-alice'))
        await assertSucceeds(setDoc(muteDoc, restriction()))
        await assertSucceeds(setDoc(banDoc, restriction()))
        const bans = (db: Firestore, n = 50) =>
          getDocs(query(collection(db, 'chat_bans'), limit(n)))
        const mutes = (db: Firestore, n = 50) =>
          getDocs(query(collectionGroup(db, 'mutes'), limit(n)))
        assert.equal((await assertSucceeds(bans(admin))).size, 1)
        assert.equal((await assertSucceeds(mutes(admin))).size, 1)
        await assertFails(bans(alice))
        await assertFails(mutes(alice))
        await assertFails(bans(admin, 51))
        await assertFails(mutes(admin, 51))
        await assertFails(getDocs(collection(admin, 'chat_bans')))
        await assertFails(getDocs(collectionGroup(admin, 'mutes')))
        await assertSucceeds(deleteDoc(banDoc))
        await assertSucceeds(deleteDoc(muteDoc))
      },
    )

    await t.test(
      'blocks are private to the owner, including from admins',
      async () => {
        const path = 'users/chat-alice/chat_blocks/chat-bob'
        const data = { created_at: serverTimestamp() }
        await assertFails(setDoc(doc(bob, path), data))
        await assertFails(setDoc(doc(alice, path), { ...data, extra: 1 }))
        await assertFails(
          setDoc(doc(alice, 'users/chat-alice/chat_blocks/chat-alice'), data),
        )
        await assertSucceeds(setDoc(doc(alice, path), data))
        await assertSucceeds(getDoc(doc(alice, path)))
        await assertSucceeds(
          getDocs(collection(alice, 'users/chat-alice/chat_blocks')),
        )
        await assertFails(getDoc(doc(bob, path)))
        await assertFails(getDoc(doc(admin, path)))
        await assertFails(getDoc(doc(guest, path)))
        await assertFails(
          getDocs(collection(bob, 'users/chat-alice/chat_blocks')),
        )
        await assertFails(deleteDoc(doc(bob, path)))
        await assertFails(updateDoc(doc(alice, path), data))
        await assertSucceeds(deleteDoc(doc(alice, path)))
      },
    )

    await t.test(
      'one immutable report per signed-in user per message and bounded private admin triage',
      async () => {
        const path = `${target}/chat_reports/chat-unverified`
        const queue = (db: Firestore) =>
          query(
            collectionGroup(db, 'chat_reports'),
            where('dismissed', '==', false),
            orderBy('created_at', 'desc'),
            limit(50),
          )
        await assertFails(setDoc(doc(guest, path), reportData()))
        await assertFails(setDoc(doc(bob, path), reportData()))
        await assertFails(
          setDoc(
            doc(
              unverified,
              `${message(autoId(alice))}/chat_reports/chat-unverified`,
            ),
            reportData(),
          ),
        )
        await assertFails(
          setDoc(doc(unverified, path), {
            ...reportData(),
            note: 'x'.repeat(501),
          }),
        )
        await assertFails(
          setDoc(doc(unverified, path), { ...reportData(), reason: 'unknown' }),
        )
        await assertSucceeds(setDoc(doc(unverified, path), reportData()))
        await assertSucceeds(
          setDoc(doc(bob, `${target}/chat_reports/chat-bob`), reportData()),
        )
        await assertFails(setDoc(doc(unverified, path), reportData()))
        await assertSucceeds(getDoc(doc(unverified, path)))
        await assertFails(getDoc(doc(alice, path)))
        await assertFails(getDoc(doc(guest, path)))
        await assertFails(getDocs(queue(unverified)))
        await assertFails(getDocs(collectionGroup(admin, 'chat_reports')))
        assert.equal((await assertSucceeds(getDocs(queue(admin)))).size, 2)
        await assertFails(updateDoc(doc(unverified, path), { dismissed: true }))
        await assertFails(
          updateDoc(doc(admin, path), { dismissed: true, reason: 'other' }),
        )
        await assertFails(deleteDoc(doc(admin, path)))
        await assertSucceeds(updateDoc(doc(admin, path), { dismissed: true }))
        await assertFails(setDoc(doc(unverified, path), reportData()))
        assert.equal((await assertSucceeds(getDocs(queue(admin)))).size, 1)
      },
    )

    await t.test(
      'author and admin can only redact soft-deleted messages',
      async () => {
        await assertFails(updateDoc(doc(bob, target), softDelete))
        await assertFails(updateDoc(doc(alice, target), { text: 'edited' }))
        await assertFails(
          updateDoc(doc(admin, target), { author_handle: 'chat-admin' }),
        )
        await assertFails(updateDoc(doc(alice, target), { deleted: true }))
        await assertFails(deleteDoc(doc(alice, target)))
        await assertFails(deleteDoc(doc(admin, target)))
        await assertSucceeds(updateDoc(doc(alice, target), softDelete))
        const deleted = (await getDoc(doc(bob, target))).data()!
        assert.equal(deleted.author_uid, 'chat-alice')
        assert.equal(deleted.deleted, true)
        assert.equal(deleted.text, '')
        assert.deepEqual(deleted.items, [])
        await assertFails(updateDoc(doc(admin, target), { deleted: false }))
        await assertFails(
          setDoc(doc(alice, `${target}/chat_reports/chat-alice`), reportData()),
        )
        const other = autoId(bob)
        await assertSucceeds(post(bob, 'chat-bob', { id: other }))
        await assertSucceeds(updateDoc(doc(admin, message(other)), softDelete))
      },
    )
    await t.test(
      'a banned email stays banned under a new account id (README 2026-12-27)',
      async () => {
        const sha = (value: string) =>
          createHash('sha256').update(value).digest('hex')
        await env.withSecurityRulesDisabled(async (context) => {
          const db = context.firestore()
          for (const uid of ['chat-carol', 'chat-dave', 'chat-erin'])
            await setDoc(doc(db, `users/${uid}`), {
              handle: uid,
              display_name: uid,
              avatar_url: null,
              created_at: Timestamp.now(),
            })
          await setDoc(
            doc(db, `chat_ban_emails/${sha('banned@example.com')}`),
            {
              ends_at: null,
              created_at: Timestamp.now(),
              created_by: 'account-deletion',
            },
          )
          await setDoc(
            doc(db, `chat_ban_emails/${sha('expired@example.com')}`),
            {
              ends_at: Timestamp.fromMillis(Date.now() - 1000),
              created_at: Timestamp.now(),
              created_by: 'account-deletion',
            },
          )
        })
        const as = (uid: string, email: string) =>
          env
            .authenticatedContext(uid, { email_verified: true, email })
            .firestore()
        // Same email, any capital letters, new account id: refused.
        await assertFails(
          post(as('chat-carol', 'Banned@Example.com'), 'chat-carol'),
        )
        // Another email, an expired ban, and a sign-in with no email: allowed.
        await assertSucceeds(
          post(as('chat-dave', 'dave@example.com'), 'chat-dave'),
        )
        await assertSucceeds(
          post(as('chat-erin', 'expired@example.com'), 'chat-erin'),
        )
        // Nobody can read or write the list from a browser.
        await assertFails(
          getDoc(doc(admin, `chat_ban_emails/${sha('banned@example.com')}`)),
        )
        await assertFails(
          setDoc(doc(admin, `chat_ban_emails/${sha('x@example.com')}`), {
            ends_at: null,
          }),
        )
      },
    )
  } finally {
    await env.cleanup()
  }
})
