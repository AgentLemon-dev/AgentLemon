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
  } finally {
    await env.cleanup()
  }
})
