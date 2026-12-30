import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing'
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { createProfileSavesStore } from '../src/services/profileSavesStore'

test('liked list: the owner picks who can read, nobody else writes', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    await env.withSecurityRulesDisabled(async (c) => {
      // bob and alice are accepted friends. carol is a stranger.
      for (const [a, b] of [
        ['alice', 'bob'],
        ['bob', 'alice'],
      ])
        await setDoc(doc(c.firestore(), 'users', a, 'relationships', b), {
          sender_uid: 'alice',
          status: 'accepted',
        })
    })
    // dave and alice follow each other: friends under the new definition.
    await env.withSecurityRulesDisabled(async (c) => {
      for (const [target, follower] of [
        ['alice', 'dave'],
        ['dave', 'alice'],
      ])
        await setDoc(
          doc(c.firestore(), 'users', target, 'followers', follower),
          { follower_uid: follower, target_uid: target, status: 'active' },
        )
    })
    const db = Object.fromEntries(
      ['alice', 'bob', 'carol', 'dave'].map((u) => [
        u,
        env.authenticatedContext(u).firestore(),
      ]),
    )
    const anon = env.unauthenticatedContext().firestore()
    const store = (u: string) => createProfileSavesStore(db[u], u)

    // No document yet: the owner sees the private default, others see nothing.
    assert.equal((await store('alice').get('alice'))?.visibility, 'private')
    assert.equal(await store('bob').get('alice'), null)

    const items = ['agent:a-1', 'skill:s-1'] as const
    await assertSucceeds(
      store('alice').save({ items: [...items], visibility: 'private' }),
    )
    assert.equal(
      await store('bob').get('alice'),
      null,
      'private hides from friends',
    )

    await assertSucceeds(
      store('alice').save({ items: [...items], visibility: 'friends' }),
    )
    assert.deepEqual((await store('bob').get('alice'))?.items, [...items])
    assert.equal(
      await store('carol').get('alice'),
      null,
      'friends only hides from strangers',
    )
    assert.deepEqual((await store('dave').get('alice'))?.items, [...items])

    await assertSucceeds(
      store('alice').save({ items: [...items], visibility: 'public' }),
    )
    assert.equal((await store('carol').get('alice'))?.items.length, 2)
    await assertFails(getDoc(doc(anon, 'liked', 'alice')))

    // Writes: owner only, exact fields, at most 100 items.
    const write = (
      u: string,
      owner: string,
      extra: Record<string, unknown> = {},
    ) =>
      setDoc(doc(db[u], 'liked', owner), {
        items: [],
        visibility: 'public',
        updated_at: serverTimestamp(),
        ...extra,
      })
    await assertSucceeds(write('alice', 'alice'))
    await assertFails(write('bob', 'alice'))
    await assertFails(
      write('alice', 'alice', { items: Array(101).fill('agent:x') }),
    )
    await assertFails(write('alice', 'alice', { visibility: 'everyone' }))
    await assertFails(write('alice', 'alice', { extra: 1 }))
    await assertFails(write('alice', 'alice', { updated_at: new Date(0) }))

    // Adding or choosing never writes back what another tab already changed,
    // and only a public, approved item can be added.
    await env.withSecurityRulesDisabled(async (c) => {
      const fs = c.firestore()
      const item = (visibility: string, review_status: string) => ({
        owner_uid: 'bob',
        visibility,
        review_status,
      })
      await setDoc(doc(fs, 'skills/open'), item('public', 'approved'))
      await setDoc(doc(fs, 'skills/waiting'), item('public', 'pending'))
      await setDoc(doc(fs, 'agents/friends'), item('friends', 'pending'))
      await setDoc(doc(fs, 'agents/secret'), item('private', 'pending'))
    })
    await store('alice').setVisibility('private')
    const olderTab = store('alice')
    await store('alice').setVisibility('friends')
    await olderTab.set('skill:open', true)
    for (const key of [
      'skill:waiting',
      'skill:gone',
      'agent:friends',
      'agent:secret',
    ] as const)
      await olderTab.set(key, true)
    assert.deepEqual(await store('alice').current(), {
      items: ['skill:open'],
      visibility: 'friends',
    })
    await olderTab.setVisibility('private')
    await olderTab.set('skill:open', false)
    assert.deepEqual(await store('alice').current(), {
      items: [],
      visibility: 'private',
    })

    // The old Bookmarks record: its owner only, whatever it says.
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'profile_saves', 'alice'), {
        items: ['skill:open'],
        visibility: 'public',
        updated_at: new Date(),
      })
    })
    await assertSucceeds(getDoc(doc(db.alice, 'profile_saves', 'alice')))
    for (const u of ['bob', 'carol', 'dave'])
      await assertFails(getDoc(doc(db[u], 'profile_saves', 'alice')))
  } finally {
    await env.cleanup()
  }
})
