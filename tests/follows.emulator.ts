import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing'
import {
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { createFollowStore } from '../src/services/followStore'

test('follows and private accounts', async (t) => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  await env.clearFirestore()
  const ctx = (uid: string, verified = true) =>
    env.authenticatedContext(uid, { email_verified: verified }).firestore()
  const db = Object.fromEntries(
    ['alice', 'bob', 'carol', 'dave', 'erin'].map((u) => [u, ctx(u)]),
  )
  const s = (u: string) => createFollowStore(db[u], u)
  await env.withSecurityRulesDisabled(async (c) => {
    for (const u of ['alice', 'bob', 'carol', 'dave', 'erin'])
      await setDoc(doc(c.firestore(), 'users', u), { handle: `${u}-user` })
    // dave and bob are accepted friends.
    for (const [a, b] of [
      ['bob', 'dave'],
      ['dave', 'bob'],
    ])
      await setDoc(doc(c.firestore(), 'users', a, 'relationships', b), {
        sender_uid: 'bob',
        status: 'accepted',
      })
  })
  try {
    await t.test('public accounts accept follows immediately', async () => {
      assert.equal(await s('bob').follow('alice'), 'active')
      assert.equal(await s('alice').countFollowers('alice'), 1)
      assert.equal((await s('carol').listFollowers('alice')).items.length, 1)
      assert.equal(await s('bob').countFollowing(), 1)
      assert.equal((await s('bob').listFollowing()).items.length, 1)
      await assertFails(
        getDocs(
          query(
            collectionGroup(db.carol, 'followers'),
            where('follower_uid', '==', 'bob'),
            limit(10),
          ),
        ),
      )
    })
    await t.test('follow writes are validated', async () => {
      const now = serverTimestamp()
      const bad = (id: string, data: Record<string, unknown>, who = 'carol') =>
        assertFails(
          setDoc(
            doc(
              db[who],
              'users',
              id.split('_')[1],
              'followers',
              id.split('_')[0],
            ),
            data,
          ),
        )
      await bad('carol_alice', {
        follower_uid: 'carol',
        target_uid: 'alice',
        status: 'pending',
        created_at: now,
      })
      await bad('bob_alice', {
        follower_uid: 'carol',
        target_uid: 'alice',
        status: 'active',
        created_at: now,
      })
      await bad(
        'alice_alice',
        {
          follower_uid: 'alice',
          target_uid: 'alice',
          status: 'active',
          created_at: now,
        },
        'alice',
      )
      await bad('dave_alice', {
        follower_uid: 'dave',
        target_uid: 'alice',
        status: 'active',
        created_at: now,
      })
      await bad('carol_alice', {
        follower_uid: 'carol',
        target_uid: 'alice',
        status: 'active',
        created_at: now,
        extra: 1,
      })
      await assertFails(
        setDoc(
          doc(ctx('carol', false), 'users', 'alice', 'followers', 'carol'),
          {
            follower_uid: 'carol',
            target_uid: 'alice',
            status: 'active',
            created_at: now,
          },
        ),
      )
    })
    await t.test('private accounts hold requests until approved', async () => {
      await assertSucceeds(s('alice').setPrivate(true))
      assert.equal(await s('bob').isPrivate('alice'), true)
      // Cannot write someone else's privacy flag.
      await assertFails(
        setDoc(doc(db.carol, 'account_privacy', 'alice'), { private: false }),
      )
      assert.equal(await s('carol').follow('alice'), 'pending')
      // Cannot self-approve or forge active.
      await assertFails(s('carol').approve('carol'))
      await assertFails(
        setDoc(doc(db.dave, 'users', 'alice', 'followers', 'dave'), {
          follower_uid: 'dave',
          target_uid: 'alice',
          status: 'active',
          created_at: serverTimestamp(),
        }),
      )
      // Pending is not counted, and not listed for outsiders.
      assert.equal(await s('alice').countFollowers('alice'), 1)
      assert.equal(
        (await s('alice').listFollowers('alice', 'pending')).items.length,
        1,
      )
      await assertFails(s('erin').listFollowers('alice', 'pending'))
      await assertSucceeds(s('alice').approve('carol'))
      assert.equal(await s('alice').countFollowers('alice'), 2)
    })
    await t.test(
      'private follower lists need approval or friendship',
      async () => {
        // bob follows alice (approved earlier), carol approved: both can list.
        assert.equal((await s('bob').listFollowers('alice')).items.length, 2)
        assert.equal((await s('carol').listFollowers('alice')).items.length, 2)
        assert.equal((await s('alice').listFollowers('alice')).items.length, 2)
        // erin has no relationship: refused.
        await assertFails(s('erin').listFollowers('alice'))
        await assertFails(s('erin').countFollowers('alice'))
      },
    )
    await t.test(
      'an old friend record does not open a private account',
      async () => {
        await assertSucceeds(s('dave').setPrivate(false))
        await assertSucceeds(s('bob').setPrivate(true))
        await s('erin')
          .follow('bob')
          .then((r) => assert.equal(r, 'pending'))
        // An old friend record gives nothing; only an approved follow does.
        await assertFails(s('dave').listFollowers('bob', 'active'))
        await assertFails(s('carol').listFollowers('bob', 'active'))
      },
    )
    await t.test('pages of followers and following do not repeat', async () => {
      await s('dave').setPrivate(false)
      for (const u of ['alice', 'bob', 'carol']) await s(u).follow('dave')
      const first = await s('erin').listFollowers('dave', 'active', 2)
      assert.equal(first.items.length, 2)
      const second = await s('erin').listFollowers(
        'dave',
        'active',
        2,
        first.cursor!,
      )
      const ids = [...first.items, ...second.items].map((i) => i.follower_uid)
      assert.equal(ids.length, 3)
      assert.equal(new Set(ids).size, 3)
      // erin follows two public accounts (active) and two private ones (pending).
      for (const target of ['dave', 'carol', 'alice', 'bob']) {
        await s('erin').unfollow(target)
        await s('erin').follow(target)
      }
      for (const status of ['active', 'pending'] as const) {
        const f1 = await s('erin').listFollowing(status, 1)
        assert.equal(f1.items.length, 1)
        assert.notEqual(f1.cursor, 'erin')
        assert.equal(f1.cursor, f1.items[0].target_uid)
        const f2 = await s('erin').listFollowing(status, 1, f1.cursor!)
        assert.equal(f2.items.length, 1)
        assert.notEqual(f2.items[0].target_uid, f1.items[0].target_uid)
      }
      // A stranger asking about a follow that does not exist gets null.
      assert.equal(await s('erin').getFollow('alice', 'carol'), null)
      for (const u of ['alice', 'bob', 'carol']) await s(u).unfollow('dave')
      for (const target of ['dave', 'carol', 'alice', 'bob'])
        await s('erin').unfollow(target)
    })
    await t.test('unfollow, decline and remove', async () => {
      await assertSucceeds(s('erin').unfollow('bob'))
      await s('erin').follow('bob')
      await assertSucceeds(s('bob').removeFollower('erin'))
      await assertFails(
        deleteDoc(doc(db.erin, 'users', 'alice', 'followers', 'carol')),
      )
      await assertSucceeds(s('carol').unfollow('alice'))
      await assertSucceeds(s('alice').removeFollower('bob'))
    })
    await t.test('going public approves pending requests', async () => {
      await s('carol').follow('alice')
      await s('erin').follow('alice')
      await assertSucceeds(s('alice').setPrivate(false))
      assert.equal(await s('alice').countFollowers('alice'), 2)
      assert.equal(await s('bob').isPrivate('alice'), false)
    })
    await t.test('blocking removes and stops followers', async () => {
      const block = (owner: string, blocked: string) =>
        doc(db[owner], 'users', owner, 'chat_blocks', blocked)
      const blockAndRemove = (owner: string, blocked: string) => {
        const batch = writeBatch(db[owner])
        batch.set(block(owner, blocked), { created_at: serverTimestamp() })
        batch.delete(doc(db[owner], 'users', owner, 'followers', blocked))
        return batch.commit()
      }
      // A block that leaves the follower in place is refused.
      await assertFails(
        setDoc(block('alice', 'erin'), { created_at: serverTimestamp() }),
      )
      await assertSucceeds(blockAndRemove('alice', 'erin'))
      assert.equal(await s('alice').getFollow('erin', 'alice'), null)
      assert.equal(await s('alice').countFollowers('alice'), 1)
      // The blocked user cannot follow a public account again.
      await assertFails(s('erin').follow('alice'))
      // Nor send a request to a private one.
      await assertSucceeds(
        setDoc(block('bob', 'carol'), { created_at: serverTimestamp() }),
      )
      await assertFails(s('carol').follow('bob'))
      // Blocking also clears a pending request.
      assert.equal(await s('dave').follow('bob'), 'pending')
      await assertSucceeds(blockAndRemove('bob', 'dave'))
      assert.equal(await s('bob').getFollow('dave', 'bob'), null)
      // Unblocking lets them follow again.
      await assertSucceeds(deleteDoc(block('alice', 'erin')))
      assert.equal(await s('erin').follow('alice'), 'active')
    })
    await t.test(
      'mutual follows are friends and unfollowing ends it',
      async () => {
        await env.withSecurityRulesDisabled(async (c) => {
          await setDoc(doc(c.firestore(), 'agents', 'erin-friends'), {
            owner_uid: 'erin',
            visibility: 'friends',
            review_status: 'pending',
          })
        })
        const readable = (u: string) =>
          getDoc(doc(db[u], 'agents', 'erin-friends'))
        await assertSucceeds(s('dave').setPrivate(false))
        await assertSucceeds(s('erin').setPrivate(false))
        await s('carol').unfollow('erin')
        await s('erin').unfollow('carol')
        // One-way follow in either direction is not friendship.
        await s('carol').follow('erin')
        await assertFails(readable('carol'))
        await s('carol').unfollow('erin')
        await s('erin').follow('carol')
        await assertFails(readable('carol'))
        // Both directions active: friends.
        await s('carol').follow('erin')
        await assertSucceeds(readable('carol'))
        // Unfollowing from either side ends friends-only access.
        await s('erin').unfollow('carol')
        await assertFails(readable('carol'))
        await s('erin').follow('carol')
        await assertSucceeds(readable('carol'))
        await s('carol').unfollow('erin')
        await assertFails(readable('carol'))
        await s('erin').unfollow('carol')
      },
    )
    await t.test('a pending request is not friendship', async () => {
      await assertSucceeds(s('erin').setPrivate(true))
      assert.equal(await s('dave').follow('erin'), 'pending')
      assert.equal(await s('erin').follow('dave'), 'active')
      await assertFails(getDoc(doc(db.dave, 'agents', 'erin-friends')))
      await assertSucceeds(s('erin').approve('dave'))
      await assertSucceeds(getDoc(doc(db.dave, 'agents', 'erin-friends')))
      await s('dave').unfollow('erin')
      await s('erin').unfollow('dave')
    })
  } finally {
    await env.cleanup()
  }
})
