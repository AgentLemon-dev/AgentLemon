import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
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
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore'

const entry = (by: string, extra = {}) => ({
  frozen_at: serverTimestamp(),
  frozen_by: by,
  note: 'Looks like a bot.',
  ...extra,
})

test('account freeze rules', async (t) => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-agentlemon',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  })
  const as = (uid: string) =>
    env.authenticatedContext(uid, { email_verified: true }).firestore()
  const admin = as('fz-admin')
  const bot = as('fz-bot')
  const bystander = as('fz-person')
  try {
    await env.clearFirestore()
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore()
      await setDoc(doc(db, 'admins/fz-admin'), {})
      await setDoc(doc(db, 'admins/fz-admin-2'), {})
      for (const uid of ['fz-bot', 'fz-person'])
        await setDoc(doc(db, `users/${uid}`), {
          handle: uid,
          display_name: uid,
          avatar_url: null,
          created_at: Timestamp.now(),
        })
    })

    await t.test('before a freeze the account works normally', async () => {
      await assertSucceeds(
        setDoc(doc(bot, 'account_privacy/fz-bot'), { private: false }),
      )
      await assertSucceeds(getDoc(doc(bot, 'account_privacy/fz-person')))
    })

    await t.test('only an admin can freeze, and never an admin', async () => {
      await assertFails(
        setDoc(doc(bystander, 'frozen_accounts/fz-bot'), entry('fz-person')),
      )
      await assertFails(
        setDoc(doc(admin, 'frozen_accounts/fz-admin-2'), entry('fz-admin')),
      )
      await assertFails(
        setDoc(doc(admin, 'frozen_accounts/fz-bot'), entry('someone-else')),
      )
      await assertFails(
        setDoc(
          doc(admin, 'frozen_accounts/fz-bot'),
          entry('fz-admin', { extra: 1 }),
        ),
      )
      await assertFails(
        setDoc(
          doc(admin, 'frozen_accounts/fz-bot'),
          entry('fz-admin', { note: 'x'.repeat(301) }),
        ),
      )
      await assertSucceeds(
        setDoc(doc(admin, 'frozen_accounts/fz-bot'), entry('fz-admin')),
      )
    })

    await t.test('a frozen account is locked out at once', async () => {
      await assertFails(getDoc(doc(bot, 'account_privacy/fz-person')))
      await assertFails(
        setDoc(doc(bot, 'account_privacy/fz-bot'), { private: true }),
      )
      await assertFails(
        setDoc(doc(bot, 'account_deletions/fz-bot'), {
          requested_at: serverTimestamp(),
        }),
      )
      await assertFails(getDocs(query(collection(bot, 'chat_rooms'), limit(5))))
    })

    await t.test(
      'other accounts and signed-out visitors are unaffected',
      async () => {
        await assertSucceeds(getDoc(doc(bystander, 'account_privacy/fz-bot')))
        await assertSucceeds(
          setDoc(doc(bystander, 'account_privacy/fz-person'), {
            private: true,
          }),
        )
      },
    )

    await t.test(
      'the frozen person can read only their own entry',
      async () => {
        const own = await assertSucceeds(
          getDoc(doc(bot, 'frozen_accounts/fz-bot')),
        )
        assert.equal(own.get('note'), 'Looks like a bot.')
        await assertFails(getDoc(doc(bystander, 'frozen_accounts/fz-bot')))
        await assertFails(
          getDocs(query(collection(bystander, 'frozen_accounts'), limit(5))),
        )
        await assertFails(deleteDoc(doc(bot, 'frozen_accounts/fz-bot')))
        await assertFails(
          setDoc(doc(bot, 'frozen_accounts/fz-bot'), entry('fz-bot')),
        )
      },
    )

    await t.test('an admin lists, and an entry cannot be edited', async () => {
      const list = await assertSucceeds(
        getDocs(query(collection(admin, 'frozen_accounts'), limit(5))),
      )
      assert.equal(list.size, 1)
      await assertFails(getDocs(collection(admin, 'frozen_accounts')))
      await assertFails(
        setDoc(doc(admin, 'frozen_accounts/fz-bot'), entry('fz-admin')),
      )
    })

    await t.test('unfreezing restores the account at once', async () => {
      await assertSucceeds(deleteDoc(doc(admin, 'frozen_accounts/fz-bot')))
      await assertSucceeds(getDoc(doc(bot, 'account_privacy/fz-person')))
      await assertSucceeds(
        setDoc(doc(bot, 'account_privacy/fz-bot'), { private: true }),
      )
    })
  } finally {
    await env.cleanup()
  }
})
