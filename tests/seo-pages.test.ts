import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  buildPages,
  itemJsonLd,
  renderPage,
  renderSitemap,
} from '../scripts/seoPages'
import type { PublicAgentItem, PublicSkillItem } from '../scripts/seoPages'
import { fetchCandidates, nameMissing } from '../scripts/seoNames'
import type { NamingCandidate, SeoStore } from '../scripts/seoNames'
import { emptySeoNames } from '../src/lib/seoNames'
import type { SeoNames } from '../src/lib/seoNames'

const author = { uid: 'u1', name: 'Dana', handle: 'dana' }
const skill = (id: string): PublicSkillItem => ({
  id,
  name: id,
  version: '1.0.0',
  description: `The ${id} skill.`,
  author,
  tags: ['writing'],
  stats: { updated_at: '2026-12-20T10:00:00.000Z' },
})
const agent = (id: string): PublicAgentItem => ({
  id,
  name: `Agent ${id}`,
  version: '1.0.0',
  description: `The ${id} agent.`,
  author,
  prompt_blueprint: {
    instructions: ['Do the first thing.'],
    verification_rules: ['Check it.'],
  },
  tools_required: [{ name: 'web' }],
})
const names = (): SeoNames => ({
  skill: {
    humanizer: {
      title: 'Free AI Humanizer',
      description: 'Makes AI text sound human.',
    },
  },
  agent: {
    coach: { title: 'Free AI Study Coach', description: 'Plans your study.' },
  },
})

test('every Verified public item gets a page; the search name is the page title', () => {
  const pages = buildPages({
    agents: [agent('coach'), agent('unnamed')],
    skills: [skill('humanizer'), skill('pending')],
    skillText: () => '# Humanize\n\nRewrite it.',
    verified: new Set(['skill_humanizer', 'agent_coach', 'agent_unnamed']),
    names: names(),
  })
  // `pending` is not Verified, so it has no page.
  assert.deepEqual(
    pages.map((p) => `${p.kind}_${p.id}`),
    ['agent_coach', 'agent_unnamed', 'skill_humanizer'],
  )
  const named = pages.find((p) => p.id === 'humanizer')!
  assert.equal(named.searchTitle, 'Free AI Humanizer')
  assert.equal(
    named.name,
    'Humanizer',
    "the author's own name is what the card shows",
  )
  const unnamed = pages.find((p) => p.id === 'unnamed')!
  assert.equal(
    unnamed.searchTitle,
    'Agent unnamed',
    'falls back to the author name until named',
  )
  assert.equal(named.authorName, 'Dana')
})

test('a Verified council gets its own page and sitemap line; others do not', () => {
  const council = (id: string) => ({
    id,
    name: `Council ${id}`,
    version: '1.0.0',
    description: `The ${id} council.`,
    author,
    members: [
      { ref: { kind: 'skill', id: 'humanizer' }, role: 'Writer', order: 2 },
      { ref: { kind: 'agent', id: 'coach' }, role: 'Planner', order: 1 },
    ],
    stats: { updated_at: '2026-12-21T10:00:00.000Z' },
  })
  const pages = buildPages({
    agents: [agent('coach')],
    skills: [skill('humanizer')],
    councils: [council('team'), council('pending')],
    skillText: () => '',
    councilText: () => 'Work in order.',
    verified: new Set(['council_team']),
    names: names(),
  })
  assert.deepEqual(
    pages.map((p) => `${p.kind}_${p.id}`),
    ['council_team'],
  )
  assert.equal(pages[0].searchTitle, 'Council team')
  assert.deepEqual(pages[0].members, [
    'Planner: Agent coach',
    'Writer: Humanizer',
  ])
  assert.match(
    renderSitemap(pages),
    /<loc>https:\/\/agentlemon\.dev\/councils\/team<\/loc><lastmod>2026-12-21<\/lastmod>/,
  )
})

test('a private item cannot appear: with no Verified entry nothing is built', () => {
  assert.deepEqual(
    buildPages({
      agents: [],
      skills: [skill('humanizer')],
      skillText: () => '',
      verified: new Set(),
      names: names(),
    }),
    [],
  )
})

test('the sitemap lists the fixed pages and every item at its own address, with a date', () => {
  const pages = buildPages({
    agents: [agent('coach')],
    skills: [skill('humanizer')],
    skillText: () => '',
    verified: new Set(['skill_humanizer', 'agent_coach']),
    names: names(),
  })
  const xml = renderSitemap(pages)
  assert.match(xml, /<loc>https:\/\/agentlemon\.dev\/<\/loc>/)
  assert.match(xml, /<loc>https:\/\/agentlemon\.dev\/academy<\/loc>/)
  assert.match(
    xml,
    /<loc>https:\/\/agentlemon\.dev\/skills\/humanizer<\/loc><lastmod>2026-12-20<\/lastmod>/,
  )
  assert.match(xml, /<loc>https:\/\/agentlemon\.dev\/agents\/coach<\/loc>/)
  assert.doesNotMatch(xml, /web\.app|\/ai\//)
})

test('renderPage writes the tags and the text into the HTML and escapes them', () => {
  const template = readFileSync(
    new URL('../index.html', import.meta.url),
    'utf8',
  )
  const html = renderPage(template, {
    title: 'Free "AI" <Humanizer>',
    description: 'Tom & Jerry </script><script>alert(1)</script>',
    canonical: 'https://agentlemon.dev/skills/x',
    jsonLd: [{ name: '</script><b>' }],
    bodyHtml: '<main><h1>Hello</h1></main>',
  })
  assert.match(
    html,
    /<title>Free &quot;AI&quot; &lt;Humanizer&gt; · AgentLemon<\/title>/,
  )
  assert.match(
    html,
    /<link rel="canonical" href="https:\/\/agentlemon\.dev\/skills\/x" \/>/,
  )
  assert.match(html, /<div id="root"><main><h1>Hello<\/h1><\/main><\/div>/)
  assert.doesNotMatch(html, /<script>alert\(1\)/)
  assert.doesNotMatch(html, /<\/script><b>/)
})

test('structured data carries the author name and, as an alternate name, the search name the card shows', () => {
  const [page] = buildPages({
    agents: [],
    skills: [skill('humanizer')],
    skillText: () => '',
    verified: new Set(['skill_humanizer']),
    names: names(),
  })
  const [ld] = itemJsonLd(page) as Record<string, unknown>[]
  assert.equal(ld.url, 'https://agentlemon.dev/skills/humanizer')
  assert.equal(ld.name, 'Humanizer')
  assert.equal(ld.alternateName, 'Free AI Humanizer')
})

// ---- the naming job -------------------------------------------------------

function memoryStore(initial = emptySeoNames()) {
  const names = initial
  const failures: Record<string, number> = {}
  const store: SeoStore = {
    read: async () => ({ names, failures }),
    async write(kind, id, name, count) {
      if (name) names[kind][id] = name
      failures[`${kind}_${id}`] = count
    },
  }
  return { store, names, failures }
}
const cand = (
  kind: 'skill' | 'agent',
  id: string,
  sample = false,
): NamingCandidate => ({
  kind,
  id,
  name: id,
  description: `Does ${id}.`,
  tags: [],
  body: '',
  sample,
})
const good = (title: string) => ({
  ok: true as const,
  model: 'm',
  limits: {},
  content: JSON.stringify({
    title,
    description: `${title} helps you get this job done fast.`,
  }),
})

test('naming: people first, in small batches', async () => {
  const { store, names } = memoryStore()
  const asked: string[] = []
  const summary = await nameMissing(
    {
      store,
      candidates: async () => [
        cand('skill', 'sample-a', true),
        cand('skill', 'mine'),
        cand('agent', 'mine2'),
      ],
      ask: async (messages) => {
        asked.push(messages[1].content)
        return good('Free AI Writer')
      },
      log: () => {},
    },
    2,
  )
  assert.deepEqual(summary, { named: 2, failed: 0, waiting: 1 })
  assert.ok(asked[0].includes('mine') && !asked[0].includes('sample-a'))
  assert.equal(names.skill.mine.title, 'Free AI Writer')
  assert.equal(names.agent.mine2.title, 'Free AI Writer')
  assert.equal(names.skill['sample-a'], undefined)
})

test('naming: a quota stop ends the run, a bad answer is counted, three strikes stop retries', async () => {
  const { store, failures } = memoryStore()
  const deps = (reply: Parameters<typeof nameMissing>[0]['ask']) => ({
    store,
    candidates: async () => [cand('skill', 'a')],
    ask: reply,
    log: () => {},
  })
  assert.deepEqual(
    await nameMissing(
      deps(async () => ({ ok: false, reason: 'quota', detail: '' })),
    ),
    { named: 0, failed: 0, waiting: 1 },
  )
  for (let i = 0; i < 4; i++)
    await nameMissing(
      deps(async () => ({
        ok: true,
        model: 'm',
        limits: {},
        content: 'nonsense',
      })),
    )
  assert.equal(failures.skill_a, 3, 'stops asking after three failures')
})

test('naming reads only Verified items from the public files', async () => {
  const files: Record<string, unknown> = {
    '/verification.json': { v: ['skill_ok', 'agent_ok'], u: ['skill_bad'] },
    '/catalog.json': [
      {
        id: 'ok',
        name: 'Ok',
        description: 'd',
        author: { uid: 'u' },
        prompt_blueprint: { instructions: ['a', 'b'] },
      },
      { id: 'nope', name: 'N', description: 'd' },
    ],
    '/skills.json': {
      skills: [
        {
          id: 'ok',
          version: '1.0.0',
          name: 'ok',
          description: 'd',
          author: { uid: 'agentforge' },
        },
        { id: 'bad', version: '1.0.0', name: 'bad', description: 'd' },
      ],
    },
    '/skills/ok/1.0.0.json': {
      files: [{ path: 'SKILL.md', content: '---\nname: ok\n---\nBody text' }],
    },
  }
  const fake = (async (url: string) => {
    const path = url.replace('https://site.test', '')
    return path in files
      ? { ok: true, status: 200, json: async () => files[path] }
      : { ok: false, status: 404, json: async () => null }
  }) as unknown as typeof fetch
  const found = await fetchCandidates('https://site.test', fake)
  assert.deepEqual(
    found.map((c) => `${c.kind}_${c.id}`),
    ['agent_ok', 'skill_ok'],
  )
  assert.equal(found[0].body, 'a\nb')
  assert.equal(found[1].body, 'Body text')
  assert.equal(found[1].sample, true)
})

test('naming downloads only one small file when every Verified item is named', async () => {
  const asked: string[] = []
  const fake = (async (url: string) => {
    asked.push(url.replace('https://site.test', ''))
    return {
      ok: true,
      status: 200,
      json: async () => ({ v: ['skill_ok', 'agent_ok', 'council_team'] }),
    }
  }) as unknown as typeof fetch
  const names: SeoNames = {
    skill: { ok: { title: 't', description: 'd' } },
    agent: {},
  } as unknown as SeoNames
  const summary = await nameMissing({
    store: {
      // The agent failed three times, so it is left alone.
      read: async () => ({ names, failures: { agent_ok: 3 } }),
      write: async () => assert.fail('nothing to write'),
    },
    candidates: (needed) =>
      fetchCandidates('https://site.test', fake, undefined, needed),
    ask: async () => assert.fail('nothing to ask'),
    log: () => {},
  })
  assert.deepEqual(summary, { named: 0, failed: 0, waiting: 0 })
  assert.deepEqual(asked, ['/verification.json'])
})
