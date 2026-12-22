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
      slug: 'free-ai-humanizer',
    },
    pending: {
      title: 'Free Pending Skill',
      description: 'Not reviewed yet.',
      slug: 'free-pending-skill',
    },
  },
  agent: {
    coach: {
      title: 'Free AI Study Coach',
      description: 'Plans your study.',
      slug: 'free-ai-study-coach',
    },
    clash: {
      title: 'Free AI Humanizer',
      description: 'Same name.',
      slug: 'free-ai-humanizer',
    },
  },
})

test('only Verified, named public items get a page', () => {
  const { pages, list } = buildPages({
    agents: [agent('coach'), agent('clash'), agent('unnamed')],
    skills: [skill('humanizer'), skill('pending'), skill('unlisted')],
    skillText: () => '# Humanize\n\nRewrite it.',
    verified: new Set([
      'skill_humanizer',
      'agent_coach',
      'agent_clash',
      'agent_unnamed',
      'skill_unlisted',
    ]),
    names: names(),
  })
  // pending is not Verified, unnamed and unlisted have no name, and the agent
  // clash and the skill humanizer share an address (the naming job never
  // allows that), so only the first one built keeps it.
  assert.deepEqual(
    pages.map((p) => p.slug),
    ['free-ai-humanizer', 'free-ai-study-coach'],
  )
  assert.equal(list.length, 2)
  const page = pages.find((p) => p.kind === 'agent' && p.id === 'clash')!
  assert.equal(page.name, 'Agent clash', "the author's own name is kept")
  assert.equal(page.authorName, 'Dana')
})

test('a private item cannot appear: with no Verified entry nothing is built', () => {
  const { pages } = buildPages({
    agents: [],
    skills: [skill('humanizer')],
    skillText: () => '',
    verified: new Set(),
    names: names(),
  })
  assert.deepEqual(pages, [])
})

test('the sitemap lists the fixed pages and every item page, with a date', () => {
  const { pages } = buildPages({
    agents: [],
    skills: [skill('humanizer')],
    skillText: () => '',
    verified: new Set(['skill_humanizer']),
    names: names(),
  })
  const xml = renderSitemap(pages)
  assert.match(xml, /<loc>https:\/\/agentlemon\.dev\/<\/loc>/)
  assert.match(xml, /<loc>https:\/\/agentlemon\.dev\/academy\/<\/loc>/)
  assert.match(
    xml,
    /<loc>https:\/\/agentlemon\.dev\/ai\/free-ai-humanizer\/<\/loc><lastmod>2026-12-20<\/lastmod>/,
  )
  assert.doesNotMatch(xml, /web\.app/)
  assert.doesNotMatch(xml, /free-pending-skill/)
})

test('renderPage writes the tags and the text into the HTML and escapes the data', () => {
  const template = readFileSync(
    new URL('../index.html', import.meta.url),
    'utf8',
  )
  const html = renderPage(template, {
    title: 'Free "AI" <Humanizer>',
    description: 'Tom & Jerry </script><script>alert(1)</script>',
    canonical: 'https://agentlemon.dev/ai/x/',
    jsonLd: [{ name: '</script><b>' }],
    data: { text: '</script><script>alert(1)</script>' },
    bodyHtml: '<main><h1>Hello</h1></main>',
  })
  assert.match(
    html,
    /<title>Free &quot;AI&quot; &lt;Humanizer&gt; · AgentLemon<\/title>/,
  )
  assert.match(
    html,
    /<link rel="canonical" href="https:\/\/agentlemon\.dev\/ai\/x\/" \/>/,
  )
  assert.match(html, /<div id="root"><main><h1>Hello<\/h1><\/main><\/div>/)
  assert.equal(
    html.match(/<script type="application\/json" id="seo-data">/g)?.length,
    1,
  )
  assert.doesNotMatch(html, /<script>alert\(1\)/)
  assert.doesNotMatch(html, /<\/script><b>/)
})

test('item JSON-LD names the page and its place in the site', () => {
  const { pages } = buildPages({
    agents: [],
    skills: [skill('humanizer')],
    skillText: () => '',
    verified: new Set(['skill_humanizer']),
    names: names(),
  })
  const [page, crumbs] = itemJsonLd(pages[0]) as Record<string, unknown>[]
  assert.equal(page.url, 'https://agentlemon.dev/ai/free-ai-humanizer/')
  assert.equal(crumbs['@type'], 'BreadcrumbList')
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

test('naming: people first, small batches, unique addresses', async () => {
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
  assert.equal(names.skill.mine.slug, 'free-ai-writer')
  assert.equal(names.agent.mine2.slug, 'free-ai-writer-2')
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
