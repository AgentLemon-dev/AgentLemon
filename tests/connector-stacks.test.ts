import { test } from 'node:test'
import assert from 'node:assert/strict'
import { accountFixture, rpc, toolBody } from './connectorFixture'
import { skill } from './skillFixture'
import { SEED_AGENTS } from '../src/data/seedAgents'
import { copyItem, createStarterDoc, removeFromStack } from '../src/lib/stacks'
import type { StackActivityDoc, StacksDoc } from '../src/types/stack'

/** Firestore REST value encoding, as the connector writes it. */
function encode(value: unknown): object {
  if (value === null) return { nullValue: null }
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'boolean') return { booleanValue: value }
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
  if ('booleanValue' in value) return value.booleanValue
  if ('nullValue' in value) return null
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

function setup() {
  const client = accountFixture()
  const stacksName = client.projectRoot + 'users/alice/private/stacks'
  const activityName = client.projectRoot + 'users/alice/private/stack_activity'
  const seed = (doc: StacksDoc) =>
    client.documents.set(stacksName, {
      fields: (encode(doc) as { mapValue: { fields: object } }).mapValue.fields,
      updateTime: 'seed',
    })
  const read = <T>(name: string) => {
    const doc = client.documents.get(name)
    return doc ? (decode({ mapValue: { fields: doc.fields } }) as T) : undefined
  }
  return {
    client,
    seed,
    stacks: () => read<StacksDoc>(stacksName),
    activity: () => read<StackActivityDoc>(activityName),
    stacksVersion: () => client.documents.get(stacksName)?.updateTime,
  }
}

test('saves from Claude land in the Claude stack and show in the activity log', async () => {
  const { client, seed, stacks, activity } = setup()
  const { access_token } = await client.connect()
  const call = async (name: string, args: object = {}) =>
    toolBody(await client.send(rpc(name, args), '/account/mcp', access_token))

  // No stacks yet: nothing is placed and get_my_stack says how to start.
  assert.match((await call('get_my_stack')).message, /No stacks are set up/)
  assert.equal(activity(), undefined)

  seed(createStarterDoc([], new Date(client.now()).toISOString()))
  const saved = await call('save_skill', { skill: skill() })
  assert.equal(saved.saved, true)
  assert.equal(saved.stack_note, "Saved privately. It's in your Claude stack.")
  assert.deepEqual(stacks()!.placements['skill:pdf-forms'], {
    stacks: ['claude'],
    placed_by: 'rule',
    updated_at: new Date(client.now()).toISOString(),
  })
  assert.deepEqual(
    activity()!.events.map(({ type, stack, item }) => [type, stack, item]),
    [['save', 'claude', 'skill:pdf-forms']],
  )

  // Loading the user's own item logs a load on the calling AI's stack.
  client.calls.length = 0
  await call('get_item', { kind: 'skill', id: 'pdf-forms' })
  assert.deepEqual(client.calls, [
    'connector_grants/alice',
    'skills/pdf-forms',
    // Is this copy locked? One read while nothing is on the removed list.
    'pulled_items/current',
    // A masked read of the stacks doc; the log is appended without a read.
    'users/alice/private/stacks',
    'commit',
  ])
  assert.equal(activity()!.events.at(-1)!.type, 'load')
  assert.equal(activity()!.events.at(-1)!.stack, 'claude')

  // Public seed agents are not the user's: no log, no extra reads.
  client.calls.length = 0
  await call('get_item', { kind: 'agent', id: SEED_AGENTS[0].id })
  assert.deepEqual(client.calls, ['connector_grants/alice'])

  // "What's on my stack?"
  const mine = await call('get_my_stack')
  assert.deepEqual(mine.stack, { id: 'claude', name: 'Claude', app: 'Claude' })
  assert.deepEqual(mine.items, [
    {
      kind: 'skill',
      id: 'pdf-forms',
      version: skill().version,
      name: skill().name,
    },
  ])
  assert.equal(
    mine.brief,
    [
      '# Your AgentLemon stack: Claude',
      'You cover the item below. When the user asks for one, load it with get_item and run it here.',
      '',
      'Skills',
      `- pdf-forms@${skill().version}`,
      '',
      'Not on this list? Tell the user which stack covers it, and ask before running it.',
    ].join('\n'),
  )
  assert.equal(activity()!.events.at(-1)!.type, 'read')
  const readAt = stacks()!.stacks[0].last_read_at
  assert.equal(readAt, new Date(client.now()).toISOString())

  // A second read within 10 minutes logs a read but leaves last_read_at.
  client.advance(60)
  await call('get_my_stack')
  assert.equal(stacks()!.stacks[0].last_read_at, readAt)
  assert.equal(
    activity()!.events.filter(({ type }) => type === 'read').length,
    2,
  )

  // Naming a stack works from any app; an unknown name returns the list.
  assert.equal(
    (await call('get_my_stack', { stack: 'ChatGPT' })).stack.id,
    'chatgpt',
  )
  const unknown = await call('get_my_stack', { stack: 'gemini' })
  assert.equal(unknown.stack, null)
  assert.equal(unknown.stacks.length, 2)
})

test('a saved copy of a removed item is never loaded or listed on a stack', async () => {
  const { client, seed } = setup()
  const { access_token } = await client.connect()
  const call = async (name: string, args: object = {}) =>
    toolBody(await client.send(rpc(name, args), '/account/mcp', access_token))
  const at = new Date(client.now()).toISOString()
  seed(createStarterDoc([], at))
  await call('save_skill', { skill: skill() })
  const put = (path: string, value: object) =>
    client.documents.set(client.projectRoot + path, {
      fields: (encode(value) as { mapValue: { fields: object } }).mapValue
        .fields,
      updateTime: 'seed',
    })
  put('users/alice/private/saved_copies', {
    saved_copies_schema_version: 1,
    copies: {
      'skill:pdf-forms': {
        source: 'skill:bad-original',
        version: '1.0.0',
        name: 'PDF forms',
        author: 'someone',
        follow: true,
        saved_at: at,
      },
    },
    updated_at: at,
  })
  put('pulled_items/current', { keys: ['skill:bad-original'], updated_at: at })

  const load = await client.send(
    rpc('get_item', { kind: 'skill', id: 'pdf-forms' }),
    '/account/mcp',
    access_token,
  )
  const text = JSON.stringify(await load.json())
  assert.match(text, /removed as harmful/)
  assert.doesNotMatch(text, /SKILL\.md/)

  const mine = await call('get_my_stack')
  assert.deepEqual(mine.items, [])
  assert.doesNotMatch(mine.brief, /pdf-forms/)
  assert.match(mine.brief, /removed as harmful/)

  const listed = await call('list_my_items', { kind: 'skill' })
  assert.match(listed.items[0].locked, /removed as harmful/)
})

test('several stacks ask, a failed placement never fails the save, and council members are placed', async () => {
  const { client, seed, stacks } = setup()
  const { access_token } = await client.connect()
  const call = async (name: string, args: object = {}) =>
    toolBody(await client.send(rpc(name, args), '/account/mcp', access_token))
  const at = new Date(client.now()).toISOString()
  const base = createStarterDoc([], at)

  // Two Claude stacks: get_my_stack lists them and asks.
  seed({
    ...base,
    stacks: [
      ...base.stacks,
      { ...base.stacks[0], id: 'claude-work', name: 'Claude work' },
    ],
  })
  const ask = await call('get_my_stack')
  assert.equal(ask.stack, null)
  assert.match(ask.message, /Several stacks are for Claude/)

  // A full stacks doc: the agent still saves, with a note.
  const full = Object.fromEntries(
    Array.from({ length: 600 }, (_, i) => [
      `skill:s${i}`,
      { stacks: [], placed_by: 'rule', updated_at: at },
    ]),
  )
  seed({ ...base, placements: full } as StacksDoc)
  const manifest = { ...SEED_AGENTS[0], id: 'stack-agent' }
  const saved = await call('save_agent', { manifest, save_anyway: true })
  assert.equal(saved.saved, true)
  assert.equal(saved.stack_note, 'Saved, but not placed in a stack.')

  // A council and its new members are all placed.
  seed(base)
  const member = { ...SEED_AGENTS[1], id: 'council-member-one' }
  const council = await call('save_council', {
    save_anyway: true,
    manifest: {
      council_schema_version: 1,
      id: 'stack-council',
      version: '1.0.0',
      name: 'Stack council',
      description: 'Two members that check each other.',
      tags: ['test'],
      instructions:
        'Run the first member, then hand its output to the second member.',
      members: [
        {
          ref: { kind: 'agent', id: member.id, version: member.version },
          role: 'first',
          order: 1,
        },
        {
          ref: {
            kind: 'agent',
            id: SEED_AGENTS[2].id,
            version: SEED_AGENTS[2].version,
          },
          role: 'second',
          order: 2,
        },
      ],
    },
    member_items: [{ kind: 'agent', manifest: member }],
  })
  assert.equal(council.saved, true)
  assert.match(council.stack_note, /Claude stack/)
  assert.deepEqual(stacks()!.placements['agent:council-member-one'].stacks, [
    'claude',
  ])
  assert.deepEqual(stacks()!.placements['council:stack-council'].stacks, [
    'claude',
  ])
})

test('unreadable stacks are distinguished from an account without stacks', async () => {
  const { client, seed, activity } = setup()
  const { access_token } = await client.connect()
  const send = (name: string, args: object = {}) =>
    client.send(rpc(name, args), '/account/mcp', access_token)

  const doc = createStarterDoc([], new Date(client.now()).toISOString())
  seed({ ...doc, updated_at: 'invalid' })
  await assert.rejects(
    toolBody(await send('get_my_stack')),
    /Your stacks could not be read/,
  )
  const saved = await toolBody(await send('save_skill', { skill: skill() }))
  assert.equal(saved.saved, true)
  assert.match(saved.stack_note, /Saved, but not placed/)
  assert.equal(activity(), undefined)
})

test('a full activity log never stops a save from being placed', async () => {
  const { client, seed, stacks, activity } = setup()
  const { access_token } = await client.connect()
  const call = async (name: string, args: object = {}) =>
    toolBody(await client.send(rpc(name, args), '/account/mcp', access_token))
  const at = new Date(client.now()).toISOString()
  seed(createStarterDoc([], at))
  // The rules refuse a stored log over 400 events, so the append is refused.
  const activityName = client.projectRoot + 'users/alice/private/stack_activity'
  const full: StackActivityDoc = {
    stacks_schema_version: 1,
    events: Array.from({ length: 400 }, (_, i) => ({
      at: new Date(Date.parse(at) - (400 - i) * 1000).toISOString(),
      type: 'load' as const,
      stack: 'claude',
      item: `skill:old-${i}` as const,
    })),
    updated_at: at,
  }
  client.documents.set(activityName, {
    fields: (encode(full) as { mapValue: { fields: object } }).mapValue.fields,
    updateTime: 'seed-log',
  })

  const saved = await call('save_skill', { skill: skill() })
  assert.equal(saved.saved, true)
  assert.equal(saved.stack_note, "Saved privately. It's in your Claude stack.")
  assert.deepEqual(stacks()!.placements['skill:pdf-forms'].stacks, ['claude'])
  // The log is untouched; get_my_stack's full rewrite trims it later.
  assert.equal(activity()!.events.length, 400)
})

test('get_my_stack lists items the user pinned on that stack, at their exact version', async () => {
  const { client, seed } = setup()
  const { access_token } = await client.connect()
  const call = async (name: string, args: object = {}) =>
    toolBody(await client.send(rpc(name, args), '/account/mcp', access_token))
  const at = new Date(client.now()).toISOString()
  seed(createStarterDoc([], at))
  const pin = (stacks: string[]) => ({
    version: '1.2.0',
    name: 'Options pricing',
    author: 'Maya Lin',
    stacks,
    pinned_at: at,
  })
  client.documents.set(client.projectRoot + 'users/alice/private/stack_pins', {
    fields: (
      encode({
        stack_pins_schema_version: 1,
        pins: {
          'skill:options-pricing': pin(['claude']),
          'agent:exam-coach': pin(['chatgpt']),
        },
        updated_at: at,
      }) as { mapValue: { fields: object } }
    ).mapValue.fields,
    updateTime: 'seed',
  })
  const mine = await call('get_my_stack')
  assert.deepEqual(mine.pinned, [
    {
      kind: 'skill',
      id: 'options-pricing',
      version: '1.2.0',
      name: 'Options pricing',
      author: 'Maya Lin',
    },
  ])
  assert.match(mine.brief, /skill options-pricing@1\.2\.0 by Maya Lin/)
  assert.doesNotMatch(mine.brief, /exam-coach/)
})

test('get_my_stack still returns what the page assigns to each AI (Stacks page change, 2026-12-13)', async () => {
  const { client, seed, stacks } = setup()
  const { access_token } = await client.connect()
  const call = async (name: string, args: object = {}) =>
    toolBody(await client.send(rpc(name, args), '/account/mcp', access_token))
  const at = new Date(client.now())
  seed(createStarterDoc([], at.toISOString()))
  await call('save_skill', { skill: skill() })
  const ids = (body: { items: { id: string }[] }) =>
    body.items.map((item) => item.id)
  // The Claude stack, selected by the calling app, lists the item.
  assert.deepEqual(ids(await call('get_my_stack')), ['pdf-forms'])

  // The page's "AIs that load this" checkbox adds ChatGPT (copyItem), then
  // clears Claude (removeFromStack). The connector follows each change.
  const key = 'skill:pdf-forms'
  seed(copyItem(stacks()!, key, 'chatgpt', at))
  assert.deepEqual(ids(await call('get_my_stack')), ['pdf-forms'])
  assert.deepEqual(ids(await call('get_my_stack', { stack: 'ChatGPT' })), [
    'pdf-forms',
  ])
  seed(removeFromStack(stacks()!, key, 'claude', at))
  assert.deepEqual(ids(await call('get_my_stack')), [])
  assert.deepEqual(ids(await call('get_my_stack', { stack: 'ChatGPT' })), [
    'pdf-forms',
  ])
})
