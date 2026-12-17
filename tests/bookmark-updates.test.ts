import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarizeSkill } from '../scripts/skillExport'
import { skillVersionPath } from '../src/lib/skillSchema'
import { createSkillReader } from '../packages/mcp-server/src/skills'
import { newerVersionNotice } from '../packages/mcp-server/src/newerVersion'
import { accountFixture, rpc, toolBody } from './connectorFixture'
import { SEED_AGENTS } from '../src/data/seedAgents'
import { createStarterDoc } from '../src/lib/stacks'
import { skill as skillFixture } from './skillFixture'

// Owner decision, 2026-12-17 (Aidan): no auto-update. When an AI goes to use
// a bookmarked item that has a newer version, it tells the user and asks:
// use the new one, learn more, or stay on the old one.

const body = (result: unknown) =>
  JSON.parse(
    (result as { content: { text: string }[] }).content[0].text,
  ) as Record<string, unknown>

function encode(value: unknown): object {
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'number') return { integerValue: String(value) }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } }
  return {
    mapValue: {
      fields: Object.fromEntries(
        Object.entries(value as object).map(([k, v]) => [k, encode(v)]),
      ),
    },
  }
}
function decode(value: Record<string, unknown>): unknown {
  if ('stringValue' in value) return value.stringValue
  if ('integerValue' in value) return Number(value.integerValue)
  if ('arrayValue' in value)
    return (
      ((value.arrayValue as { values?: Record<string, unknown>[] }).values ??
        []) as Record<string, unknown>[]
    ).map(decode)
  const fields =
    (value.mapValue as { fields?: Record<string, Record<string, unknown>> })
      .fields ?? {}
  return Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [k, decode(v)]),
  )
}

const agent = SEED_AGENTS[0]
const key = `agent:${agent.id}`

function setup() {
  const client = accountFixture()
  const at = new Date(client.now()).toISOString()
  const root = client.projectRoot + 'users/alice/private/'
  const put = (doc: string, value: object) =>
    client.documents.set(root + doc, {
      fields: (encode(value) as { mapValue: { fields: object } }).mapValue
        .fields,
      updateTime: 'seed',
    })
  put('stacks', createStarterDoc([], at))
  put('stack_pins', {
    stack_pins_schema_version: 1,
    pins: {
      [key]: {
        version: '0.0.1',
        name: agent.name,
        author: 'Maya Lin',
        stacks: ['claude'],
        pinned_at: at,
      },
    },
    updated_at: at,
  })
  const pin = () =>
    (
      decode({
        mapValue: { fields: client.documents.get(root + 'stack_pins')!.fields },
      }) as { pins: Record<string, Record<string, string>> }
    ).pins[key]
  return { client, pin }
}

test('get_my_stack flags a bookmark with a newer public version and says to ask', async () => {
  const { client } = setup()
  const { access_token } = await client.connect()
  const mine = await toolBody(
    await client.send(rpc('get_my_stack'), '/account/mcp', access_token),
  )
  const pinned = mine.pinned as Record<string, string>[]
  assert.equal(pinned[0].update_available, agent.version)
  assert.match(mine.brief, new RegExp(`NEW VERSION ${agent.version}`))
  assert.match(mine.brief, /Never switch on your own/)
})

test('stay keeps the old version and stops the notice for that version', async () => {
  const { client, pin } = setup()
  const { access_token } = await client.connect()
  const call = async (name: string, args: object = {}) =>
    toolBody(await client.send(rpc(name, args), '/account/mcp', access_token))
  const done = await call('update_bookmark', { item: key, answer: 'stay' })
  assert.equal(done.changed, true)
  assert.equal(pin().version, '0.0.1')
  assert.equal(pin().dismissed_version, agent.version)
  const mine = await call('get_my_stack')
  assert.equal((mine.pinned as object[])[0].update_available, undefined)
  assert.doesNotMatch(mine.brief, /NEW VERSION/)
})

test('switch moves the bookmark to the newest version and clears the answer', async () => {
  const { client, pin } = setup()
  const { access_token } = await client.connect()
  const call = async (name: string, args: object = {}) =>
    toolBody(await client.send(rpc(name, args), '/account/mcp', access_token))
  await call('update_bookmark', { item: key, answer: 'stay' })
  // A later answer can still change its mind.
  const done = await call('update_bookmark', { item: key, answer: 'switch' })
  assert.equal(done.changed, true)
  assert.equal(pin().version, agent.version)
  assert.equal(pin().dismissed_version, undefined)
  const again = await call('update_bookmark', { item: key, answer: 'switch' })
  assert.equal(again.changed, false)
})

test('update_bookmark on something that is not bookmarked changes nothing', async () => {
  const { client } = setup()
  const { access_token } = await client.connect()
  const done = await toolBody(
    await client.send(
      rpc('update_bookmark', { item: 'skill:nothing-here', answer: 'switch' }),
      '/account/mcp',
      access_token,
    ),
  )
  assert.equal(done.changed, false)
})

test('get_skill on an older version carries a newer_version notice', async () => {
  const old = { ...skillFixture(), version: '1.0.0' }
  const latest = { ...skillFixture(), version: '1.1.0' }
  const call = createSkillReader(async (path) => {
    if (path === 'skills.json')
      return { skill_schema_version: 1, skills: [summarizeSkill(latest)] }
    if (path === skillVersionPath(old.id, '1.0.0')) return old
    if (path === skillVersionPath(old.id, '1.1.0')) return latest
    throw new Error('missing ' + path)
  })
  const loaded = body(
    await call('get_skill', { skill_id: `${old.id}@1.0.0` }),
  ) as { newer_version?: { version: string; message: string } }
  assert.equal(loaded.newer_version?.version, '1.1.0')
  assert.match(loaded.newer_version!.message, /stay on 1\.0\.0/)
  const current = body(await call('get_skill', { skill_id: old.id }))
  assert.equal('newer_version' in current, false)
})

test('the newer_version notice is empty when nothing is newer', () => {
  assert.deepEqual(newerVersionNotice('agent', 'a', '1.0.0', '1.0.0'), {})
  assert.deepEqual(newerVersionNotice('agent', 'a', '1.2.0', '1.0.0'), {})
  assert.deepEqual(newerVersionNotice('agent', 'a', '1.0.0', undefined), {})
})

// Owner decision, 2026-12-17 (Aidan): the same notice for every bookmark, on
// any AI's stack or only in Saved, shown each time until answered.
function setupNotices() {
  const { client } = setup()
  const at = new Date(client.now()).toISOString()
  const other = SEED_AGENTS[1]
  const savedOnly = SEED_AGENTS[2]
  const put = (path: string, value: object) =>
    client.documents.set(client.projectRoot + path, {
      fields: (encode(value) as { mapValue: { fields: object } }).mapValue
        .fields,
      updateTime: 'seed',
    })
  put('users/alice/private/stack_pins', {
    stack_pins_schema_version: 1,
    pins: {
      [key]: {
        version: '0.0.1',
        name: agent.name,
        author: 'Maya Lin',
        stacks: ['claude'],
        pinned_at: at,
      },
      [`agent:${other.id}`]: {
        version: '0.0.1',
        name: other.name,
        author: 'Maya Lin',
        stacks: ['chatgpt'],
        pinned_at: at,
      },
    },
    updated_at: at,
  })
  put('profile_saves/alice', {
    items: [`agent:${savedOnly.id}`],
    visibility: 'private',
    updated_at: at,
  })
  put('users/alice/private/bell_seen', {
    bell_seen_schema_version: 1,
    saved: { [`agent:${savedOnly.id}`]: '0.0.1' },
    first_seen: {},
    updated_at: at,
  })
  const seen = () =>
    (
      decode({
        mapValue: {
          fields: client.documents.get(
            client.projectRoot + 'users/alice/private/bell_seen',
          )!.fields,
        },
      }) as { saved: Record<string, string> }
    ).saved
  return { client, other, savedOnly, seen }
}

test('get_my_stack and account_status list newer versions of the other bookmarks', async () => {
  const { client, other, savedOnly } = setupNotices()
  const { access_token } = await client.connect()
  const call = async (name: string, args: object = {}) =>
    toolBody(await client.send(rpc(name, args), '/account/mcp', access_token))
  const mine = await call('get_my_stack')
  const items = (mine.notices as { item: string; where: string }[]).map(
    ({ item, where }) => `${item} ${where}`,
  )
  assert.deepEqual(
    items.sort(),
    [
      `agent:${other.id} other_stack`,
      `agent:${savedOnly.id} saved_only`,
    ].sort(),
  )
  // The Claude-stack bookmark is covered by the pinned list, not repeated here.
  assert.ok(!items.some((line) => line.startsWith(key)))
  assert.match(mine.brief, /Newer versions of the user's other bookmarks/)
  assert.match(mine.brief, /Never switch on your own/)
  const status = await call('account_status')
  assert.equal((status.notices as unknown[]).length, 3)
  assert.match(status.notices_instruction, /update_bookmark/)
})

test('answering a saved-only notice marks it seen and stops it', async () => {
  const { client, savedOnly, seen } = setupNotices()
  const { access_token } = await client.connect()
  const call = async (name: string, args: object = {}) =>
    toolBody(await client.send(rpc(name, args), '/account/mcp', access_token))
  const item = `agent:${savedOnly.id}`
  const done = await call('update_bookmark', { item, answer: 'stay' })
  assert.equal(done.changed, true)
  assert.equal(seen()[item], savedOnly.version)
  const mine = await call('get_my_stack')
  assert.ok(!(mine.notices as { item: string }[]).some((n) => n.item === item))
})
