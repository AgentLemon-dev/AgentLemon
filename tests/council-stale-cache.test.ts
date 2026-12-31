import { test } from 'node:test'
import assert from 'node:assert/strict'
import { currentCouncils } from '../src/services/councilPublicFresh'
import {
  councilVersionPath,
  parsePublicCouncilIndex,
} from '../src/lib/councilSchema'
import { skillVersionPath } from '../src/lib/skillSchema'
import { summarizeSkill } from '../scripts/skillExport'
import { skill } from './skillFixture'
import type { CouncilManifest } from '../src/types/council'

// A browser keeps each public file for five minutes, so right after a publish
// one file can be older than another. `cached` is what the browser holds;
// `deployed` is what the site serves to a reader that asks again.
const member = skill({ visibility: 'public' })
const second = skill({ visibility: 'public', id: 'second' })
const council: CouncilManifest = {
  council_schema_version: 1,
  id: 'new-team',
  version: '1.0.0',
  visibility: 'public',
  author: member.author,
  name: 'New team',
  description: 'A team published a moment ago.',
  tags: ['writing'],
  stats: { updated_at: member.stats.updated_at },
  instructions: 'Work in order.',
  members: [member, second].map((item, index) => ({
    ref: { kind: 'skill' as const, id: item.id, version: item.version },
    role: 'Help',
    order: index + 1,
  })),
}
const { instructions, ...entry } = council
const index = (councils: unknown[]) => ({
  council_schema_version: 1,
  councils,
})
const listed = index([
  {
    ...entry,
    instructions_bytes: Buffer.byteLength(instructions),
    member_count: 2,
  },
])
const skills = (...items: (typeof member)[]) => ({
  skill_schema_version: 1,
  skills: items.map((item) => summarizeSkill(item)),
})
const deployed: Record<string, unknown> = {
  'councils.json': listed,
  'skills.json': skills(member, second),
  [councilVersionPath(council.id, council.version)]: council,
  [skillVersionPath(member.id, member.version)]: member,
  [skillVersionPath(second.id, second.version)]: second,
}

async function withBrowserCache<T>(
  cached: Record<string, unknown>,
  run: () => Promise<T>,
) {
  const real = globalThis.fetch
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const path = url.slice(1)
    const body =
      init?.cache !== 'no-cache' && path in cached
        ? cached[path]
        : deployed[path]
    // Hosting answers a missing path with the site's page and status 200.
    return new Response(
      body === undefined ? '<!doctype html>' : JSON.stringify(body),
    )
  }) as typeof fetch
  try {
    return await run()
  } finally {
    globalThis.fetch = real
  }
}

test('a new council opens when the browser holds an older file', async () => {
  parsePublicCouncilIndex(listed)
  const stale: Record<string, unknown>[] = [
    { 'skills.json': skills(member) },
    { 'councils.json': index([]) },
    { [councilVersionPath(council.id, council.version)]: 'not a council' },
  ]
  for (const cached of stale) {
    const { items } = await withBrowserCache(cached, () =>
      currentCouncils.get(council.id),
    )
    assert.equal(items.length, 2, Object.keys(cached)[0])
  }
})

test('a council that is not public still reports that', async () => {
  await assert.rejects(
    withBrowserCache({}, () => currentCouncils.get('no-such-team')),
    { name: 'CouncilNotPublic' },
  )
})
