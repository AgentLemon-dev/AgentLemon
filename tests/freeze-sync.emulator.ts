import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deleteApp, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { syncFreezes } from '../scripts/freezeSync'
import { processDeletions } from '../scripts/processAccountDeletions'

test('freeze sync disables, re-enables, skips admins, and holds deletions', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-freeze' }, 'freeze')
  const db = getFirestore(app)
  const auth = getAuth(app)
  try {
    for (const uid of ['bot', 'person', 'boss'])
      await auth.createUser({ uid, email: `${uid}@example.com` })
    await db.doc('admins/boss').set({})
    const mark = (uid: string) =>
      db.doc(`frozen_accounts/${uid}`).set({
        frozen_at: Timestamp.now(),
        frozen_by: 'boss',
        note: '',
      })
    await mark('bot')
    await mark('boss') // cannot happen through the rules; the job still refuses
    await mark('ghost') // no sign-in account behind it

    const first = await syncFreezes(db, auth)
    assert.deepEqual(first.problems, [])
    assert.equal(first.disabled, 1)
    const bot = await auth.getUser('bot')
    assert.equal(bot.disabled, true)
    assert.equal(bot.customClaims?.frozen, true)
    assert.equal((await auth.getUser('boss')).disabled, false)
    assert.equal((await auth.getUser('person')).disabled, false)

    // Running again changes nothing.
    const again = await syncFreezes(db, auth)
    assert.equal(again.disabled + again.enabled, 0)

    // A request to delete the account waits while it is frozen.
    await db
      .doc('account_deletions/bot')
      .set({ requested_at: Timestamp.fromMillis(1) })
    await db.doc('users/bot').set({ handle: 'bot-handle' })
    const held = await processDeletions(db, auth)
    assert.equal(held.finished + held.failed + held.erased, 0)
    assert.ok((await db.doc('users/bot').get()).exists)

    // Unfreezing lets the person back in, and keeps their other claims.
    await auth.setCustomUserClaims('bot', { frozen: true, other: 1 })
    await db.doc('frozen_accounts/bot').delete()
    const back = await syncFreezes(db, auth)
    assert.equal(back.enabled, 1)
    const restored = await auth.getUser('bot')
    assert.equal(restored.disabled, false)
    assert.deepEqual(restored.customClaims, { other: 1 })
  } finally {
    await deleteApp(app)
  }
})

test('a half-done freeze or unfreeze is finished by a later run', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-retry' }, 'retry')
  const db = getFirestore(app)
  const auth = getAuth(app)
  const failing = (method: 'updateUser' | 'revokeRefreshTokens') =>
    new Proxy(auth, {
      get(target, property) {
        if (property === method)
          return async () => {
            throw Object.assign(new Error('secret detail'), {
              code: 'auth/insufficient-permission',
            })
          }
        const value = Reflect.get(target, property)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  try {
    await auth.createUser({ uid: 'bot', email: 'bot@example.com' })
    await auth.createUser({ uid: 'off', email: 'off@example.com' })
    await auth.updateUser('off', { disabled: true })
    // Token times are whole seconds, so let the freeze come later.
    await new Promise((resolve) => setTimeout(resolve, 1100))
    const mark = (uid: string) =>
      db.doc(`frozen_accounts/${uid}`).set({ frozen_at: Timestamp.now() })
    await mark('bot')

    const noRevoke = await syncFreezes(db, failing('revokeRefreshTokens'))
    assert.deepEqual(noRevoke.problems, [
      'disable: auth/insufficient-permission',
    ])
    assert.equal((await syncFreezes(db, auth)).disabled, 1)
    assert.equal((await syncFreezes(db, auth)).disabled, 0)

    await db.doc('frozen_accounts/bot').delete()
    const noEnable = await syncFreezes(db, failing('updateUser'))
    assert.deepEqual(noEnable.problems, [
      'enable: auth/insufficient-permission',
    ])
    assert.equal((await auth.getUser('bot')).customClaims?.frozen, true)
    assert.equal((await syncFreezes(db, auth)).enabled, 1)
    assert.equal((await auth.getUser('bot')).disabled, false)

    // An account that was already disabled stays disabled after an unfreeze.
    await mark('off')
    await syncFreezes(db, auth)
    await db.doc('frozen_accounts/off').delete()
    await syncFreezes(db, auth)
    assert.equal((await auth.getUser('off')).disabled, true)
  } finally {
    await deleteApp(app)
  }
})
