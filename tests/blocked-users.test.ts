import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  clearBlockedSnapshot,
  getBlockedSnapshot,
  isBlockedUser,
  isOfficialAccount,
  setBlockedSnapshot,
} from '../src/lib/blockedUsers'

const blocked = {
  ready: true,
  uids: new Set(['uid-bad']),
  handles: new Set(['bad-person']),
}

test('a person is blocked by id or by username, in any letter case', () => {
  assert.equal(isBlockedUser(blocked, { uid: 'uid-bad' }), true)
  assert.equal(isBlockedUser(blocked, { handle: 'Bad-Person' }), true)
  assert.equal(
    isBlockedUser(blocked, { uid: 'someone', handle: 'someone' }),
    false,
  )
  assert.equal(isBlockedUser(blocked, {}), false)
  assert.equal(isBlockedUser(blocked, { uid: null, handle: null }), false)
})

test('the shared list is replaced and cleared as a whole', () => {
  setBlockedSnapshot(blocked)
  assert.equal(getBlockedSnapshot().uids.has('uid-bad'), true)
  clearBlockedSnapshot()
  assert.equal(getBlockedSnapshot().ready, false)
  assert.equal(getBlockedSnapshot().uids.size, 0)
})

test('the official account is never blocked, even with a block on record', () => {
  const all = {
    ready: true,
    uids: new Set(['agentforge', 'uid-official']),
    handles: new Set(['agentlemon']),
  }
  assert.equal(isBlockedUser(all, { uid: 'agentforge' }), false)
  assert.equal(
    isBlockedUser(all, { uid: 'uid-official', handle: 'AgentLemon' }),
    false,
  )
  assert.equal(isOfficialAccount({ handle: 'agentlemon-fan' }), false)
})
