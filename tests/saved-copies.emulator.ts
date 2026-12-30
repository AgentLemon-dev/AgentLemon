import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore'

test('saved copies are private and only admins list pulled items', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon-saved-copies',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  await env.clearFirestore()
  const as = (uid: string) => env.authenticatedContext(uid).firestore()
  const sam = as('sam')
  const other = as('other')
  const admin = as('admin')
  const guest = env.unauthenticatedContext().firestore()
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'admins/admin'), {})
  })

  const record = {
    saved_copies_schema_version: 1,
    copies: {},
    updated_at: new Date().toISOString(),
  }
  const mine = (db: typeof sam) => doc(db, 'users/sam/private/saved_copies')
  await assertSucceeds(setDoc(mine(sam), record))
  await assertSucceeds(getDoc(mine(sam)))
  await assertFails(getDoc(mine(other)))
  await assertFails(getDoc(mine(admin)))
  await assertFails(setDoc(mine(other), record))
  await assertFails(setDoc(mine(sam), { ...record, extra: 1 }))
  await assertFails(setDoc(mine(sam), { ...record, copies: 'no' }))
  await assertSucceeds(deleteDoc(mine(sam)))

  const pulled = (db: typeof sam) => doc(db, 'pulled_items/current')
  const list = { keys: ['skill:bad'], updated_at: new Date().toISOString() }
  await assertFails(setDoc(pulled(sam), list))
  await assertSucceeds(setDoc(pulled(admin), list))
  await assertSucceeds(getDoc(pulled(sam)))
  await assertFails(getDoc(pulled(guest)))
  await assertFails(setDoc(pulled(admin), { ...list, note: 'x' }))
  await assertFails(deleteDoc(pulled(admin)))
  await env.cleanup()
})
