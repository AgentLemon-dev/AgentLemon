import { test } from 'node:test'
import assert from 'node:assert/strict'
import { currentAgent, currentSkill } from '../src/lib/currentItem'
import { SEED_AGENTS } from '../src/data/seedAgents'
import { summarizeSkill } from '../scripts/skillExport'
import { skill } from './skillFixture'

test('a link to a new item asks the site for the current list', async () => {
  const item = skill({ visibility: 'public' })
  const agent = { ...SEED_AGENTS[0], visibility: 'public' as const }
  const real = globalThis.fetch
  const seen: (RequestCache | undefined)[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    seen.push(init?.cache)
    return new Response(
      JSON.stringify(
        url.endsWith('catalog.json')
          ? [agent]
          : { skill_schema_version: 1, skills: [summarizeSkill(item)] },
      ),
    )
  }) as typeof fetch
  try {
    assert.equal((await currentSkill(item.id))?.id, item.id)
    assert.equal((await currentAgent(agent.id))?.id, agent.id)
    assert.equal(await currentSkill('no-such-skill'), null)
    assert.equal(await currentAgent('no-such-agent'), null)
    assert.deepEqual([...new Set(seen)], ['no-cache'])
  } finally {
    globalThis.fetch = real
  }
})
