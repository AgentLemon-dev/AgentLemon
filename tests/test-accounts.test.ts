import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import {
  clearBrowserMemory,
  forgetSignIn,
  isNewSignIn,
  testAccountId,
} from '../src/lib/testAccounts'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    get length() {
      return store.size
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
})
beforeEach(() => store.clear())

test('the document id is the lower-case email, or nothing', () => {
  assert.equal(testAccountId(' Name@Example.COM '), 'name@example.com')
  assert.equal(testAccountId('not an email'), null)
  assert.equal(testAccountId('a/b@example.com'), null)
  assert.equal(testAccountId(''), null)
})

test('a sign-in counts once; a restored session does not', () => {
  assert.equal(isNewSignIn('u1', 'Tue, 16 Dec 2026 10:00:00 GMT'), true)
  assert.equal(isNewSignIn('u1', 'Tue, 16 Dec 2026 10:00:00 GMT'), false)
  assert.equal(isNewSignIn('u1', 'Tue, 16 Dec 2026 11:00:00 GMT'), true)
  assert.equal(isNewSignIn('u1', undefined), false)
})

test('a failed reset check can be asked again on the next load', () => {
  assert.equal(isNewSignIn('u1', 'time'), true)
  forgetSignIn('u1')
  assert.equal(isNewSignIn('u1', 'time'), true)
})

test('clearing forgets this user and Academy, and nobody else', () => {
  store.set('agentlemon.profile.u1', '{"handle":"x","welcomed":true}')
  store.set('agentlemon.bell.reviews.u1', '[]')
  store.set('agentlemon.academy.done', '["a"]')
  store.set('agentlemon.firstVisit.seen', '1')
  store.set('agentlemon.connectorSteps.seen', '1')
  store.set('agentlemon.profile.u2', '{"handle":"y","welcomed":true}')
  store.set('agentlemon.theme', 't6')
  isNewSignIn('u1', 'time')
  clearBrowserMemory('u1')
  assert.deepEqual(
    [...store.keys()].sort(),
    [
      'agentlemon.profile.u2',
      'agentlemon.testaccount.seen.u1',
      'agentlemon.theme',
    ].sort(),
  )
})
