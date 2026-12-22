import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  findBySlug,
  itemPath,
  parseNaming,
  readSeoNames,
  slugify,
  uniqueSlug,
} from '../src/lib/seoNames'
import { matchRoute } from '../src/router/routes'
import { seoTagsFor } from '../src/lib/seoTags'
import { markdownBlocks } from '../src/lib/seoPage'

test('slugify makes plain lowercase addresses', () => {
  assert.equal(slugify('Free AI Humanizer'), 'free-ai-humanizer')
  assert.equal(
    slugify('Résumé & Cover Letter Helper!'),
    'resume-and-cover-letter-helper',
  )
  assert.equal(slugify('  ---  '), '')
})

test('uniqueSlug never repeats an address and never takes a reserved one', () => {
  const taken = new Set(['free-ai-humanizer', 'free-ai-humanizer-2'])
  assert.equal(uniqueSlug('Free AI Humanizer', taken), 'free-ai-humanizer-3')
  assert.equal(uniqueSlug('Index', new Set()), 'index-ai')
  assert.equal(uniqueSlug('???', new Set()), 'ai-tool')
})

test('parseNaming accepts a clean answer', () => {
  assert.deepEqual(
    parseNaming(
      '{"title":"Free AI Humanizer","description":"Rewrites stiff AI text so it reads like a person wrote it."}',
    ),
    {
      title: 'Free AI Humanizer',
      description: 'Rewrites stiff AI text so it reads like a person wrote it.',
    },
  )
  // Models often wrap JSON in prose or fences.
  assert.ok(
    parseNaming(
      'Here you go:\n```json\n{"title":"AI Resume Tailor","description":"Matches your resume to a job posting and shows what to change."}\n```',
    ),
  )
})

test('parseNaming rejects unreadable, unsafe or off-size answers', () => {
  const ok = 'Rewrites stiff AI text so it reads like a person wrote it.'
  for (const bad of [
    'not json',
    '{"title":"Free","description":"' + ok + '"}',
    '{"title":"Free AI Humanizer Tool Online For Everyone Who Writes Every Day","description":"' +
      ok +
      '"}',
    '{"title":"Visit https://spam.test Now","description":"' + ok + '"}',
    '{"title":"AgentLemon Official Humanizer","description":"' + ok + '"}',
    '{"title":"Email me@spam.test Humanizer","description":"' + ok + '"}',
    '{"title":"Free AI Humanizer","description":"short"}',
    '{"title":"Free AI Humanizer","description":"' + 'x'.repeat(200) + '"}',
    '{"title":"<b>Free AI</b> Humanizer","description":"' + ok + '"}',
    '{"title":"Free AI Humanizer","description":"' +
      ok.replace('AI', 'nigger') +
      '"}',
    '{"title":12,"description":"' + ok + '"}',
  ])
    assert.equal(parseNaming(bad), null, bad.slice(0, 50))
})

test('readSeoNames drops malformed entries and findBySlug finds the rest', () => {
  const names = readSeoNames({
    skill: {
      good: {
        title: 'Free AI Thing',
        description: 'Does a thing.',
        slug: 'free-ai-thing',
      },
      bad: { title: 'x', description: 'y', slug: 'Has Spaces' },
      worse: 'nope',
    },
    agent: null,
  })
  assert.deepEqual(Object.keys(names.skill), ['good'])
  assert.equal(findBySlug(names, 'free-ai-thing')?.id, 'good')
  assert.equal(findBySlug(names, 'missing'), null)
})

test('item pages link to the real page of the item', () => {
  assert.equal(itemPath('skill', 'pdf-forms'), '/skills/pdf-forms')
  assert.equal(itemPath('agent', 'sql-helper'), '/agents?agent=sql-helper')
})

test('/ai routes match and need no account', () => {
  assert.deepEqual(matchRoute('/ai'), { name: 'ai', params: {} })
  assert.deepEqual(matchRoute('/ai/'), { name: 'ai', params: {} })
  assert.deepEqual(matchRoute('/ai/free-ai-humanizer/'), {
    name: 'ai',
    params: { slug: 'free-ai-humanizer' },
  })
  assert.equal(matchRoute('/ai/Bad Slug').name, 'not-found')
})

test('canonical tags: folders end in a slash, account pages are noindex', () => {
  const t = (path: string) => seoTagsFor(matchRoute(path), path)
  assert.deepEqual(t('/'), {
    canonical: 'https://agentlemon.dev/',
    noindex: false,
  })
  assert.equal(t('/agents/').canonical, 'https://agentlemon.dev/agents')
  assert.equal(t('/academy').canonical, 'https://agentlemon.dev/academy/')
  assert.equal(
    t('/ai/free-ai-humanizer').canonical,
    'https://agentlemon.dev/ai/free-ai-humanizer/',
  )
  assert.deepEqual(t('/me'), { canonical: null, noindex: true })
  assert.equal(t('/settings').noindex, true)
  assert.equal(t('/nowhere').noindex, true)
})

test('markdownBlocks keeps headings, text and lists, and skips code and tables', () => {
  const blocks = markdownBlocks(
    '---\nname: x\n---\n# Title\n\nSome **bold** text with a [link](http://a.test).\n\n```sh\nrm -rf /\n```\n\n| a | b |\n\n- one\n- two\n\n## Empty heading',
  )
  assert.deepEqual(blocks, [
    { t: 'h', text: 'Title' },
    { t: 'p', text: 'Some bold text with a link.' },
    { t: 'li', text: 'one' },
    { t: 'li', text: 'two' },
  ])
})
