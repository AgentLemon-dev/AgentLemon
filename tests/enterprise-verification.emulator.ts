import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deleteApp, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import {
  processRegistrations,
  verifyRegistration,
} from '../scripts/enterpriseRegistrations'

const CODE = '86d214a0-51e3-4f7a-adac-ae197b7968b0'
const none = Object.assign(new Error('none'), { code: 'ENOTFOUND' })

/** DNS that holds only the given records. */
const dns = (records: Record<string, string[][]>) => async (host: string) => {
  if (!records[host]) throw none
  return records[host]
}

test('the job opens a workspace only for a proven company', async () => {
  const app = initializeApp({ projectId: 'demo-agentlemon-verify' }, 'verify')
  const db = getFirestore(app)
  const auth = getAuth(app)
  const run = Date.now()
  const domain = (name: string) => `${name}-${run}.example`
  const register = async (
    id: string,
    company: string,
    user: { emailVerified?: boolean; disabled?: boolean; email?: string } = {},
  ) => {
    const uid = `${id}-${run}`
    await auth.createUser({
      uid,
      email: `${id}@${company}`,
      emailVerified: true,
      ...user,
    })
    await db
      .doc(`enterprise_registrations/${uid}`)
      .set({ domain: company, name: 'Practice', challenge: CODE })
    return uid
  }
  const has = async (path: string) => (await db.doc(path).get()).exists
  const value = [['agentlemon-enterprise=', CODE]] // long records come split
  try {
    // No record, a wrong code and a code on another host all keep waiting.
    const acme = domain('acme')
    const first = await register('first', acme)
    for (const records of [
      {},
      { [`_agentlemon-enterprise.${acme}`]: [['agentlemon-enterprise=no']] },
      { [acme]: value },
    ])
      assert.equal(
        await verifyRegistration(db, auth, first, dns(records)),
        'waiting',
      )
    assert.equal(await has(`enterprise_orgs/${acme}`), false)

    const good = dns({ [`_agentlemon-enterprise.${acme}`]: value })
    assert.equal(await verifyRegistration(db, auth, first, good), 'opened')
    assert.deepEqual(
      (await db.doc(`enterprise_orgs/${acme}/members/${first}`).get()).data(),
      { role: 'admin', active: true, email: `first@${acme}` },
    )
    assert.equal(await has(`enterprise_registrations/${first}`), false)

    // A colleague with the same proof asks to join and gets no access.
    const second = await register('second', acme)
    assert.equal(await verifyRegistration(db, auth, second, good), 'joined')
    assert.equal(await has(`enterprise_orgs/${acme}/members/${second}`), false)
    assert.equal(await has(`enterprise_orgs/${acme}/requests/${second}`), true)

    // A disabled member who registers again stays disabled.
    const membership = db.doc(`enterprise_orgs/${acme}/members/${second}`)
    await membership.set({ role: 'member', active: false, email: 'x' })
    await db.doc(`enterprise_orgs/${acme}/requests/${second}`).delete()
    await db
      .doc(`enterprise_registrations/${second}`)
      .set({ domain: acme, name: 'Practice', challenge: CODE })
    assert.equal(await verifyRegistration(db, auth, second, good), 'joined')
    assert.equal((await membership.get()).get('active'), false)
    assert.equal(await has(`enterprise_orgs/${acme}/requests/${second}`), false)

    // Records added under the earlier name still count.
    const old = domain('old')
    const early = await register('early', old)
    const oldDns = dns({
      [`_agentforce-enterprise.${old}`]: [['agentforce-enterprise=' + CODE]],
    })
    assert.equal(await verifyRegistration(db, auth, early, oldDns), 'opened')

    // Accounts that must never open a workspace, even with a DNS answer.
    const everything = async () => value
    const bad = domain('bad')
    const frozen = await register('frozen', bad)
    await db.doc(`frozen_accounts/${frozen}`).set({})
    const refused = [
      frozen,
      await register('unverified', bad, { emailVerified: false }),
      await register('disabled', bad, { disabled: true }),
      await register('moved', bad, { email: `moved@${domain('elsewhere')}` }),
      await register(`person${run}`, 'gmail.com'),
    ]
    for (const uid of refused)
      assert.equal(
        await verifyRegistration(db, auth, uid, everything),
        'ineligible',
      )
    assert.equal(await has(`enterprise_orgs/${bad}`), false)
    assert.equal(await has('enterprise_orgs/gmail.com'), false)

    // A new code during the check means the old proof no longer counts.
    const slow = domain('slow')
    const editing = await register('editing', slow)
    assert.equal(
      await verifyRegistration(db, auth, editing, async () => {
        await db
          .doc(`enterprise_registrations/${editing}`)
          .update({ challenge: CODE.replace('8', '9') })
        return value
      }),
      'changed',
    )
    assert.equal(await has(`enterprise_orgs/${slow}`), false)

    // One company's broken DNS does not stop the others.
    const last = domain('last')
    const fine = await register('fine', last)
    const total = await processRegistrations(db, auth, async (host) => {
      if (host.endsWith(last)) return value
      throw Object.assign(new Error('broken'), { code: 'ESERVFAIL' })
    })
    assert.equal(total.failed, 0)
    assert.equal(total.opened, 1)
    assert.equal(await has(`enterprise_orgs/${last}/members/${fine}`), true)
  } finally {
    await deleteApp(app)
  }
})
