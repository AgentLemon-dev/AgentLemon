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
  type Firestore,
} from 'firebase/firestore'

const entry = (by: string, extra = {}) => ({
  frozen_at: serverTimestamp(),
  frozen_by: by,
  note: 'Looks like a bot.',
  ...extra,
})

const follow = (db: Firestore, who: string, target: string) =>
  setDoc(doc(db, `users/${target}/followers/${who}`), {
    follower_uid: who,
    target_uid: target,
    status: 'active',
    created_at: serverTimestamp(),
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
      const item = {
        owner_uid: 'fz-person',
        visibility: 'public',
        review_status: 'approved',
      }
      for (const path of [
        'agents/fz-item',
        'skills/fz-item',
        'councils/fz-item',
      ])
        await setDoc(doc(db, path), item)
      await setDoc(doc(db, 'chat_rooms/general'), {
        kind: 'premade',
        visibility: 'public',
        archived: false,
      })
      await setDoc(doc(db, 'chat_rooms/general/messages/m1'), {
        author_uid: 'fz-person',
        deleted: false,
      })
      for (const uid of ['fz-bot', 'fz-person'])
        await setDoc(doc(db, `users/${uid}`), {
          handle: uid,
          display_name: uid,
          avatar_url: null,
          created_at: Timestamp.now(),
        })
    })

    await t.test('before a freeze the account works normally', async () => {
      await assertSucceeds(follow(bot, 'fz-bot', 'fz-person'))
      await assertSucceeds(
        deleteDoc(doc(bot, 'users/fz-person/followers/fz-bot')),
      )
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

    const report = (db: Firestore, path: string, reporter: string) =>
      setDoc(doc(db, `${path}/reports/${reporter}`), {
        reason: 'spam',
        note: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      })
    const chatReport = (db: Firestore) =>
      setDoc(doc(db, 'chat_rooms/general/messages/m1/chat_reports/fz-bot'), {
        reason: 'spam',
        note: null,
        created_at: serverTimestamp(),
        dismissed: false,
      })
    const items = ['agents/fz-item', 'skills/fz-item', 'councils/fz-item']

    await t.test('a frozen account cannot report anything', async () => {
      for (const path of items) await assertFails(report(bot, path, 'fz-bot'))
      await assertFails(chatReport(bot))
    })

    await t.test(
      'a frozen account cannot write where the check is',
      async () => {
        await assertFails(follow(bot, 'fz-bot', 'fz-person'))
        await assertFails(
          setDoc(doc(bot, 'account_deletions/fz-bot'), {
            requested_at: serverTimestamp(),
          }),
        )
      },
    )

    await t.test(
      'reads carry no freeze check, so they cost nothing extra',
      async () => {
        // On purpose: a lookup would bill one read per request. The sign-in job
        // ends reads once the token expires (docs/ACCOUNT_FREEZE.md).
        await assertSucceeds(getDoc(doc(bot, 'account_privacy/fz-person')))
      },
    )

    await t.test('other accounts are unaffected', async () => {
      await assertSucceeds(follow(bystander, 'fz-person', 'fz-bot'))
    })

    await t.test('the frozen person reads only their own entry', async () => {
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
    })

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
      await assertSucceeds(follow(bot, 'fz-bot', 'fz-person'))
      // The same reports go through once unfrozen, so the refusals above were
      // the freeze and nothing else.
      for (const path of items)
        await assertSucceeds(report(bot, path, 'fz-bot'))
      await assertSucceeds(chatReport(bot))
    })
  } finally {
    await env.cleanup()
  }
})
