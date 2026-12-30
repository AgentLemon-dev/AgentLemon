import assert from 'node:assert/strict'
import test from 'node:test'
import { movePublic, type PublicThing } from '../src/services/goPrivate'

test('A council refused before its member moved is shared with friends after', async () => {
  let memberMoved = false
  const moves: string[] = []
  const council: PublicThing = {
    name: 'Council',
    council: true,
    move: async (to) => {
      if (to === 'friends' && !memberMoved) throw new Error('member')
      moves.push(`council:${to}`)
    },
  }
  const member: PublicThing = {
    name: 'Member',
    move: async (to) => {
      memberMoved = true
      moves.push(`member:${to}`)
    },
  }
  const result = await movePublic('me', {
    items: [council, member],
    bookmarks: false,
    unchecked: [],
  })
  assert.deepEqual(moves, ['member:friends', 'council:friends'])
  assert.deepEqual(result, { madePrivate: [], failed: [] })
})

test('An item that cannot move at all is named', async () => {
  const stuck: PublicThing = {
    name: 'Stuck',
    move: async () => {
      throw new Error('invalid')
    },
  }
  const result = await movePublic('me', {
    items: [stuck],
    bookmarks: false,
    unchecked: [],
  })
  assert.deepEqual(result, { madePrivate: [], failed: ['Stuck'] })
})
