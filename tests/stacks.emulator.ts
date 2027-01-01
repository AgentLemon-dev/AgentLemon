import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import {
  appendActivity,
  createStarterDoc,
  moveItem,
  MAX_ACTIVITY,
  MAX_ACTIVITY_STORED,
} from '../src/lib/stacks'
import { addPin, emptyPins } from '../src/lib/stackPins'
import {
  createStackStore,
  createWorkCategoryStore,
  optimisticChange,
} from '../src/services/stackStore'
import {
  hideWorkItems,
  isWorkItemHidden,
  readWorkCategories,
  renameWorkItem,
  restoreWorkItems,
  UNSORTED,
} from '../src/lib/workCategories'
import type { StacksDoc } from '../src/types/stack'

const T = '2026-12-05T12:00:00.000Z'
const starter = () =>
  createStarterDoc(
    [
      { kind: 'skill', id: 'cams45', version: '1.0.0', origin_app: 'claude' },
      { kind: 'agent', id: 'memo', version: '1.0.0', origin_app: 'chatgpt' },
    ],
    T,
  )

test('stacks rules: owner-only, shape-checked, capped; preferences unchanged', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    const alice = env.authenticatedContext('stack-alice').firestore()
    const bob = env.authenticatedContext('stack-bob').firestore()
    const anon = env.unauthenticatedContext().firestore()
    const path = 'users/stack-alice/private/stacks'
    const activityPath = 'users/stack-alice/private/stack_activity'
    const valid = starter()

    await assertSucceeds(setDoc(doc(alice, path), valid))
    await assertSucceeds(getDoc(doc(alice, path)))

    // Another user and visitors can neither read nor write it.
    await assertFails(getDoc(doc(bob, path)))
    await assertFails(setDoc(doc(bob, path), valid))
    await assertFails(deleteDoc(doc(bob, path)))
    await assertFails(getDoc(doc(anon, path)))
    await assertFails(setDoc(doc(anon, path), valid))
    await assertFails(getDocs(collection(bob, 'users/stack-alice/private')))

    // Shape checks.
    const bad: unknown[] = [
      { ...valid, stacks_schema_version: 2 },
      { ...valid, extra: true },
      { ...valid, stacks: 'claude' },
      {
        ...valid,
        stacks: Array.from({ length: 13 }, (_, i) => ({
          ...valid.stacks[0],
          id: `s${i}`,
        })),
      },
      {
        ...valid,
        rules: Array.from({ length: 41 }, (_, i) => ({
          ...valid.rules[0],
          id: `r${i}`,
        })),
      },
      {
        ...valid,
        placements: Object.fromEntries(
          Array.from({ length: 601 }, (_, i) => [
            `skill:s${i}`,
            { stacks: [], placed_by: 'rule', updated_at: T },
          ]),
        ),
      },
      { ...valid, updated_at: 5 },
    ]
    for (const data of bad)
      await assertFails(setDoc(doc(alice, path), data as StacksDoc))
    const missing = { ...valid } as Partial<StacksDoc>
    delete missing.rules
    await assertFails(setDoc(doc(alice, path), missing))

    // Other private document names stay closed.
    await assertFails(
      setDoc(doc(alice, 'users/stack-alice/private/other'), valid),
    )
    await assertFails(getDoc(doc(alice, 'users/stack-alice/private/other')))

    // Activity log: owner-only and capped.
    let log = appendActivity(null, { at: T, type: 'read', stack: 'claude' })
    await assertSucceeds(setDoc(doc(alice, activityPath), log))
    await assertFails(getDoc(doc(bob, activityPath)))
    await assertFails(setDoc(doc(bob, activityPath), log))
    for (let i = 0; i < MAX_ACTIVITY + 10; i++)
      log = appendActivity(log, { at: T, type: 'load', stack: 'claude' })
    assert.equal(log.events.length, MAX_ACTIVITY)
    await assertSucceeds(setDoc(doc(alice, activityPath), log))
    // The connector appends without reading, so up to 400 may be stored.
    const stored = Array.from(
      { length: MAX_ACTIVITY_STORED },
      () => log.events[0],
    )
    await assertSucceeds(
      setDoc(doc(alice, activityPath), { ...log, events: stored }),
    )
    await assertFails(
      setDoc(doc(alice, activityPath), {
        ...log,
        events: [...stored, log.events[0]],
      }),
    )
    await assertFails(
      setDoc(doc(alice, activityPath), { ...log, extra: 1 } as typeof log),
    )

    // Preferences still work and still reject extra fields.
    const prefs = 'users/stack-alice/private/preferences'
    await assertSucceeds(setDoc(doc(alice, prefs), { work_role: 'Software' }))
    await assertFails(setDoc(doc(alice, prefs), { nope: true }))
    await assertFails(getDoc(doc(bob, prefs)))

    await assertSucceeds(deleteDoc(doc(alice, path)))
    await assertSucceeds(deleteDoc(doc(alice, activityPath)))
  } finally {
    await env.cleanup()
  }
})

test('stack store: create, transactional change with activity, rollback, clear', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    const db = env.authenticatedContext('stack-carol').firestore()
    const store = createStackStore(db, 'stack-carol')
    assert.deepEqual(await store.load(), { doc: null, activity: null })
    await store.create(starter())
    await assert.rejects(store.create(starter()))

    const saved = await store.change(
      (current) => moveItem(current, 'skill:cams45', 'claude', 'chatgpt', T),
      [{ type: 'move', stack: 'chatgpt', item: 'skill:cams45' }],
    )
    assert.deepEqual(saved.doc.placements['skill:cams45'].stacks, ['chatgpt'])
    assert.equal(saved.activity?.events.length, 1)
    const loaded = await store.load()
    assert.equal(loaded.doc?.placements['skill:cams45'].placed_by, 'user')
    assert.equal(loaded.activity?.events[0].type, 'move')

    // Optimistic change: shown at once, then rolled back on a write error.
    const shown: StacksDoc[] = []
    const local = loaded.doc!
    await assert.rejects(
      optimisticChange(
        store,
        local,
        (current) => moveItem(current, 'skill:cams45', 'chatgpt', 'missing', T),
        (next) => shown.push(next),
      ),
    )
    // The change threw before anything was shown, so nothing changed.
    assert.equal(shown.length, 0)
    const failing = {
      change: async () => {
        throw new Error('offline')
      },
    }
    await assert.rejects(
      optimisticChange(
        failing,
        local,
        (current) => moveItem(current, 'agent:memo', 'chatgpt', 'claude', T),
        (next) => shown.push(next),
      ),
      /offline/,
    )
    assert.deepEqual(shown[0].placements['agent:memo'].stacks, ['claude'])
    assert.equal(shown[1], local)

    const cleared = await store.clearActivity(new Date(T))
    assert.equal(cleared.events.length, 0)
    await store.deleteAll()
    assert.deepEqual(await store.load(), { doc: null, activity: null })
  } finally {
    await env.cleanup()
  }
})

test('stack_pins rules: owner-only and shape-checked', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    const alice = env.authenticatedContext('pin-alice').firestore()
    const bob = env.authenticatedContext('pin-bob').firestore()
    const anon = env.unauthenticatedContext().firestore()
    const path = 'users/pin-alice/private/stack_pins'
    const valid = addPin(
      emptyPins(new Date(T)),
      { kind: 'skill', id: 'x', version: '1.0.0', name: 'X', author: 'A' },
      'claude',
      new Date(T),
    )
    await assertSucceeds(setDoc(doc(alice, path), valid))
    await assertSucceeds(getDoc(doc(alice, path)))
    await assertFails(getDoc(doc(bob, path)))
    await assertFails(setDoc(doc(bob, path), valid))
    await assertFails(deleteDoc(doc(bob, path)))
    await assertFails(getDoc(doc(anon, path)))
    for (const bad of [
      { ...valid, stack_pins_schema_version: 2 },
      { ...valid, extra: true },
      { ...valid, pins: [] },
      { ...valid, updated_at: 5 },
    ])
      await assertFails(setDoc(doc(alice, path), bad))
    await assertSucceeds(deleteDoc(doc(alice, path)))
  } finally {
    await env.cleanup()
  }
})

test('work_categories rules: owner-only and shape-checked', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    const alice = env.authenticatedContext('wc-alice').firestore()
    const bob = env.authenticatedContext('wc-bob').firestore()
    const anon = env.unauthenticatedContext().firestore()
    const path = 'users/wc-alice/private/work_categories'
    const valid = {
      schema_version: 1,
      categories: [{ id: 'c1', name: 'Marketing' }],
      by_item: { 'agent:a1': 'c1' },
      updated_at: new Date(T).toISOString(),
    }
    await assertSucceeds(setDoc(doc(alice, path), valid))
    await assertSucceeds(getDoc(doc(alice, path)))
    await assertFails(getDoc(doc(bob, path)))
    await assertFails(setDoc(doc(bob, path), valid))
    await assertFails(deleteDoc(doc(bob, path)))
    await assertFails(getDoc(doc(anon, path)))
    await assertFails(setDoc(doc(anon, path), valid))
    // Other users cannot list the collection.
    await assertFails(getDocs(collection(bob, 'users/wc-alice/private')))
    const store = createWorkCategoryStore(alice, 'wc-alice')
    const original = [
      ['agent:a1', 'c1'],
      ['skill:notes', UNSORTED],
    ] as const
    const hidden = await assertSucceeds(
      store.change((doc) => hideWorkItems(doc, original, new Date(T))),
    )
    assert.ok(readWorkCategories(hidden))
    assert.equal(hidden.by_item['agent:a1'], undefined)
    assert.equal(isWorkItemHidden(hidden, 'agent:a1'), true)
    const secondDevice = createWorkCategoryStore(
      env.authenticatedContext('wc-alice').firestore(),
      'wc-alice',
    )
    assert.equal(
      isWorkItemHidden(await secondDevice.load(), 'skill:notes'),
      true,
    )
    await store.change((doc) =>
      renameWorkItem(doc, 'skill:notes', 'skill:new-address', new Date(T)),
    )
    const restored = await secondDevice.change((doc) =>
      restoreWorkItems(
        doc,
        [original[0], ['skill:new-address', UNSORTED]],
        new Date(T),
      ),
    )
    assert.deepEqual(restored, valid)
    const categories33 = Array.from({ length: 33 }, (_, n) => ({
      id: `c${n}`,
      name: `N${n}`,
    }))
    const items601 = Object.fromEntries(
      Array.from({ length: 601 }, (_, n) => [`agent:a${n}`, 'c1']),
    )
    const items600 = Object.fromEntries(
      Array.from({ length: 600 }, (_, n) => [`agent:a${n}`, 'c1']),
    )
    await assertSucceeds(
      setDoc(doc(alice, path), { ...valid, by_item: items600 }),
    )
    for (const bad of [
      { ...valid, schema_version: 2 },
      { ...valid, extra: true },
      { ...valid, categories: {} },
      { ...valid, by_item: [] },
      { ...valid, updated_at: 5 },
      { ...valid, categories: categories33 },
      { ...valid, by_item: items601 },
    ])
      await assertFails(setDoc(doc(alice, path), bad))
    await assertSucceeds(deleteDoc(doc(alice, path)))
  } finally {
    await env.cleanup()
  }
})

test('bell_seen rules: owner-only and shape-checked', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    const alice = env.authenticatedContext('bell-alice').firestore()
    const bob = env.authenticatedContext('bell-bob').firestore()
    const anon = env.unauthenticatedContext().firestore()
    const path = 'users/bell-alice/private/bell_seen'
    const valid = {
      bell_seen_schema_version: 1,
      saved: { 'skill:x': '1.0.0' },
      first_seen: { 'skill:x@1.1.0': T },
      updated_at: T,
    }
    await assertSucceeds(setDoc(doc(alice, path), valid))
    await assertSucceeds(getDoc(doc(alice, path)))
    await assertFails(getDoc(doc(bob, path)))
    await assertFails(setDoc(doc(bob, path), valid))
    await assertFails(getDoc(doc(anon, path)))
    for (const bad of [
      { ...valid, bell_seen_schema_version: 2 },
      { ...valid, extra: true },
      { ...valid, saved: [] },
      { ...valid, updated_at: 5 },
    ])
      await assertFails(setDoc(doc(alice, path), bad))
    await assertSucceeds(deleteDoc(doc(alice, path)))
  } finally {
    await env.cleanup()
  }
})

test('profile_stacks rules: signed-in people read, only the owner writes, shape-checked', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  try {
    await env.clearFirestore()
    const alice = env.authenticatedContext('ps-alice').firestore()
    const bob = env.authenticatedContext('ps-bob').firestore()
    const anon = env.unauthenticatedContext().firestore()
    const data = (extra: object = {}) => ({
      stacks: [
        {
          id: 'claude',
          name: 'Claude',
          app: 'claude',
          color: 'teal',
          items: [],
        },
      ],
      updated_at: serverTimestamp(),
      ...extra,
    })
    await assertSucceeds(setDoc(doc(alice, 'profile_stacks/ps-alice'), data()))
    await assertSucceeds(getDoc(doc(bob, 'profile_stacks/ps-alice')))
    await assertFails(getDoc(doc(anon, 'profile_stacks/ps-alice')))
    await assertFails(setDoc(doc(bob, 'profile_stacks/ps-alice'), data()))
    await assertFails(deleteDoc(doc(bob, 'profile_stacks/ps-alice')))
    await assertFails(
      setDoc(doc(alice, 'profile_stacks/ps-alice'), data({ extra: 1 })),
    )
    await assertFails(
      setDoc(doc(alice, 'profile_stacks/ps-alice'), data({ stacks: 'x' })),
    )
    await assertFails(
      setDoc(
        doc(alice, 'profile_stacks/ps-alice'),
        data({ stacks: Array.from({ length: 13 }, () => ({})) }),
      ),
    )
    await assertFails(
      setDoc(
        doc(alice, 'profile_stacks/ps-alice'),
        data({ updated_at: 'now' }),
      ),
    )
    await assertSucceeds(deleteDoc(doc(alice, 'profile_stacks/ps-alice')))
  } finally {
    await env.cleanup()
  }
})
