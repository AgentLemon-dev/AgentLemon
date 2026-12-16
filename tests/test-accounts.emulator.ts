import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore'

const EMAIL = 'tester@example.com'

test('only admins list test accounts, and only listed accounts can delete their profile', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon-test-accounts',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  await env.clearFirestore()
  const as = (uid: string, email: string, verified = true) =>
    env
      .authenticatedContext(uid, { email, email_verified: verified })
      .firestore()
  const admin = as('admin', 'admin@example.com')
  const tester = as('tester', EMAIL)
  const unverifiedTester = as('tester', EMAIL, false)
  const other = as('other', 'other@example.com')

  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    await setDoc(doc(db, 'admins/admin'), {})
    for (const uid of ['tester', 'other']) {
      await setDoc(doc(db, `users/${uid}`), {
        handle: `${uid}-handle`,
        display_name: uid,
        avatar_url: null,
        created_at: new Date(),
      })
      await setDoc(doc(db, `handles/${uid}-handle`), { uid })
    }
  })

  const entry = (db: typeof admin) => doc(db, `test_accounts/${EMAIL}`)
  const listed = { mode: 'always', updated_at: serverTimestamp() }

  // Only an admin adds an entry, and only with a valid shape.
  await assertFails(setDoc(entry(tester), listed))
  await assertFails(setDoc(entry(admin), { ...listed, mode: 'sometimes' }))
  await assertFails(setDoc(entry(admin), { ...listed, extra: 1 }))
  await assertFails(
    setDoc(doc(admin, 'test_accounts/Tester@Example.com'), listed),
  )
  await assertSucceeds(setDoc(entry(admin), listed))

  // Before the entry exists nobody else could be wiped; now only tester can.
  await assertFails(deleteDoc(doc(other, 'users/other')))
  await assertFails(deleteDoc(doc(unverifiedTester, 'users/tester')))
  await assertFails(deleteDoc(doc(tester, 'users/other')))

  // Reads: the account reads its own entry; strangers do not.
  await assertSucceeds(getDoc(entry(tester)))
  await assertFails(getDoc(entry(other)))
  await assertFails(getDoc(entry(unverifiedTester)))

  // The account stamps wiped_at and nothing else.
  await assertSucceeds(
    updateDoc(entry(tester), { wiped_at: serverTimestamp() }),
  )
  await assertFails(updateDoc(entry(tester), { mode: 'once' }))
  await assertFails(updateDoc(entry(other), { wiped_at: serverTimestamp() }))

  // Profile and username go together in one batch for the listed account.
  const batch = writeBatch(tester)
  batch.delete(doc(tester, 'handles/tester-handle'))
  batch.delete(doc(tester, 'users/tester'))
  await assertSucceeds(batch.commit())
  // Another person's username cannot be released this way.
  const steal = writeBatch(tester)
  steal.delete(doc(tester, 'handles/other-handle'))
  await assertFails(steal.commit())

  // A one-time entry removes itself after the reset; an always entry cannot.
  await assertFails(deleteDoc(entry(tester)))
  await assertSucceeds(setDoc(entry(admin), { ...listed, mode: 'once' }))
  await assertSucceeds(deleteDoc(entry(tester)))
  await assertFails(deleteDoc(entry(other)))
  await env.cleanup()
})
