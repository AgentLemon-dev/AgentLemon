import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  AGREEMENT_CACHE_MS,
  createTermsCheck,
} from '../packages/connector/src/terms'
import type { Firestore } from '../packages/connector/src/firebase'

function store(version: string | null) {
  const state = { version, reads: [] as string[] }
  const db = {
    get: async (path: string) => {
      state.reads.push(path)
      return state.version === null
        ? null
        : { fields: { version: state.version }, updateTime: '' }
    },
  } as unknown as Firestore
  return { state, db }
}

test('no record or an older wording is refused, and accepting takes effect at once', async () => {
  const accepted = createTermsCheck(() => 0, 'v2+v2')
  const { state, db } = store(null)
  assert.equal(await accepted(db, 'ada'), false)
  state.version = 'v1+v2'
  assert.equal(await accepted(db, 'ada'), false)
  state.version = 'v2+v2'
  assert.equal(await accepted(db, 'ada'), true)
  assert.equal(state.reads.length, 3)
  assert.equal(state.reads[0], 'users/ada/private/terms_agreement')
})

test('a yes is remembered for ten minutes, per person', async () => {
  let at = 0
  const accepted = createTermsCheck(() => at, 'v1+v1')
  const { state, db } = store('v1+v1')
  await accepted(db, 'ada')
  await accepted(db, 'ada')
  assert.equal(state.reads.length, 1)
  await accepted(db, 'bob')
  assert.equal(state.reads.length, 2)
  at = AGREEMENT_CACHE_MS
  await accepted(db, 'ada')
  assert.equal(state.reads.length, 3)
})

test('with placeholder wording nothing is read and nobody is refused', async () => {
  const accepted = createTermsCheck(() => 0, null)
  const { state, db } = store(null)
  assert.equal(await accepted(db, 'ada'), true)
  assert.equal(state.reads.length, 0)
})

test('a new wording redeploys the connector', async () => {
  const workflow = await readFile('.github/workflows/connector.yml', 'utf8')
  assert.equal(workflow.split("- 'src/lib/legalVersion.ts'").length - 1, 2)
})
