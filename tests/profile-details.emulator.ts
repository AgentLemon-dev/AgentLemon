import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing'
import {
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  deleteDoc,
} from 'firebase/firestore'
import { createProfileDetailsStore } from '../src/services/profileDetailsStore'

test('private accounts: bio, links and stacks only for the owner and approved followers', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    const follow = (follower: string, status: string) => ({
      follower_uid: follower,
      target_uid: 'alice',
      status,
    })
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore()
      for (const u of ['alice', 'bob', 'carol', 'dan'])
        await setDoc(doc(db, 'users', u), { handle: `${u}-user` })
      await setDoc(doc(db, 'account_privacy', 'alice'), { private: true })
      await setDoc(
        doc(db, 'users/alice/followers/bob'),
        follow('bob', 'active'),
      )
      await setDoc(
        doc(db, 'users/alice/followers/carol'),
        follow('carol', 'pending'),
      )
      // An older document that still holds the bio and links.
      await setDoc(doc(db, 'profile_details', 'alice'), {
        bio: 'Secret.',
        links: ['https://example.com/me'],
        banner: 'dusk',
        avatar: 'bolt',
      })
      await setDoc(doc(db, 'profile_stacks', 'alice'), { stacks: [] })
    })
    const as = (uid: string) => env.authenticatedContext(uid).firestore()
    const anon = env.unauthenticatedContext().firestore()
    const get = (uid: string, path: string) => getDoc(doc(as(uid), path))

    // Before the move, the old document is closed along with the bio.
    for (const u of ['alice', 'bob'])
      await assertSucceeds(get(u, 'profile_details/alice'))
    for (const u of ['carol', 'dan'])
      await assertFails(get(u, 'profile_details/alice'))

    // A closed document says so, so no other photo is shown in its place.
    const closedView = createProfileDetailsStore(as('dan'), 'dan')
    assert.equal((await closedView.get('alice')).photoHidden, true)

    // Opening your own profile moves them.
    const mine = createProfileDetailsStore(as('alice'), 'alice')
    assert.equal((await mine.get('alice')).bio, 'Secret.')

    for (const u of ['alice', 'bob'])
      await assertSucceeds(get(u, 'profile_about/alice'))
    // Stacks are for friends: an approved follower alone is not enough.
    await assertSucceeds(get('alice', 'profile_stacks/alice'))
    await assertFails(get('bob', 'profile_stacks/alice'))
    for (const u of ['carol', 'dan']) {
      await assertFails(get(u, 'profile_about/alice'))
      await assertFails(get(u, 'profile_stacks/alice'))
      // The picture and banner stay visible, with nothing private in them.
      await assertSucceeds(get(u, 'profile_details/alice'))
      const seen = await createProfileDetailsStore(as(u), u).get('alice')
      assert.deepEqual(
        [seen.bio, seen.links, seen.banner, seen.avatar],
        ['', [], 'dusk', 'bolt'],
      )
    }
    for (const path of ['profile_about/alice', 'profile_stacks/alice'])
      await assertFails(getDoc(doc(anon, path)))
    const approved = await createProfileDetailsStore(as('bob'), 'bob').get(
      'alice',
    )
    assert.equal(approved.bio, 'Secret.')
    assert.deepEqual(approved.links, ['https://example.com/me'])

    // A tab still on the old site saves to the old place after the move.
    await setDoc(doc(as('alice'), 'profile_details', 'alice'), {
      bio: 'Newer.',
      links: [],
      banner: 'dusk',
      avatar: 'bolt',
      updated_at: serverTimestamp(),
    })
    assert.equal((await mine.get('alice')).bio, 'Newer.')
    assert.equal(
      (await get('alice', 'profile_about/alice')).data()?.bio,
      'Newer.',
    )

    // An old friend record gives nothing: Remove and Block must cut access.
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'users/alice/relationships/dan'), {
        sender_uid: 'dan',
        status: 'accepted',
      })
    })
    await assertFails(get('dan', 'profile_about/alice'))
    await assertFails(get('dan', 'profile_stacks/alice'))

    // Nobody else can write it, and the shape is checked.
    const about = (uid: string, extra: Record<string, unknown> = {}) =>
      setDoc(doc(as(uid), 'profile_about', 'alice'), {
        bio: 'x',
        links: [],
        updated_at: serverTimestamp(),
        ...extra,
      })
    await assertFails(about('bob'))
    await assertFails(about('alice', { bio: 'x'.repeat(241) }))
    await assertFails(about('alice', { links: ['a', 'b', 'c', 'd', 'e'] }))
    await assertFails(about('alice', { extra: 1 }))

    // A removed follower loses access; a public account is open again.
    await deleteDoc(doc(as('alice'), 'users/alice/followers/bob'))
    await assertFails(get('bob', 'profile_about/alice'))
    await setDoc(doc(as('alice'), 'account_privacy', 'alice'), {
      private: false,
    })
    await assertSucceeds(get('dan', 'profile_about/alice'))
    await assertSucceeds(get('dan', 'profile_stacks/alice'))
  } finally {
    await env.cleanup()
  }
})

test('profile details: owner writes preset ids, signed-in people read, nothing else', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    await env.withSecurityRulesDisabled(async (c) => {
      for (const u of ['alice', 'bob'])
        await setDoc(doc(c.firestore(), 'users', u), { handle: `${u}-user` })
    })
    const alice = env.authenticatedContext('alice').firestore()
    const bob = env.authenticatedContext('bob').firestore()
    const anon = env.unauthenticatedContext().firestore()
    const mine = createProfileDetailsStore(alice, 'alice')
    const theirs = createProfileDetailsStore(bob, 'bob')

    assert.equal((await mine.get('alice')).bio, '', 'missing reads as defaults')
    await assertSucceeds(
      mine.save({
        bio: 'Finance student.',
        links: ['https://example.com/me'],
        banner: 'dusk',
        avatar: 'google',
      }),
    )
    assert.equal((await theirs.get('alice')).banner, 'dusk')
    await assertFails(getDoc(doc(anon, 'profile_details', 'alice')))
    await assertFails(getDoc(doc(anon, 'profile_about', 'alice')))
    // Others cannot write your document.
    await assertFails(
      setDoc(doc(bob, 'profile_details', 'alice'), {
        bio: '',
        links: [],
        banner: 'lemon',
        avatar: 'google',
        updated_at: serverTimestamp(),
      }),
    )
    const base = { bio: 'x', links: [], banner: 'lemon', avatar: 'bolt' }
    const write = (extra: Record<string, unknown>) =>
      setDoc(doc(alice, 'profile_details', 'alice'), {
        ...base,
        updated_at: serverTimestamp(),
        ...extra,
      })
    await assertSucceeds(write({}))
    await assertFails(write({ bio: 'x'.repeat(241) }))
    await assertFails(write({ links: ['a', 'b', 'c', 'd', 'e'] }))
    await assertFails(write({ banner: 'x'.repeat(25) }))
    await assertFails(write({ extra: 'field' }))
    await assertFails(write({ updated_at: new Date(0) }))
    await assertFails(write({ bio: 5 }))
    await assertSucceeds(deleteDoc(doc(alice, 'profile_details', 'alice')))
    // A profile must exist before details can be written.
    await assertFails(
      setDoc(
        doc(
          env.authenticatedContext('zed').firestore(),
          'profile_details',
          'zed',
        ),
        {
          ...base,
          updated_at: serverTimestamp(),
        },
      ),
    )
  } finally {
    await env.cleanup()
  }
})
