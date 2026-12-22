import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pagePath, parseNaming, readSeoNames } from '../src/lib/seoNames'
import { legacyRedirect, matchRoute } from '../src/router/routes'
import { seoTagsFor } from '../src/lib/seoTags'
import { markdownBlocks } from '../src/lib/seoPage'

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

test('readSeoNames drops malformed entries', () => {
  const names = readSeoNames({
    skill: {
      good: { title: 'Free AI Thing', description: 'Does a thing.' },
      bad: { title: 'x'.repeat(200), description: 'y' },
      worse: 'nope',
    },
    agent: null,
  })
  assert.deepEqual(Object.keys(names.skill), ['good'])
})

test('an item keeps its own address, and /agents/<id> opens the agent card', () => {
  assert.equal(pagePath('skill', 'pdf-forms'), '/skills/pdf-forms')
  assert.equal(pagePath('agent', 'sql-helper'), '/agents/sql-helper')
  assert.deepEqual(matchRoute('/agents/sql-helper'), {
    name: 'agents',
    params: { id: 'sql-helper' },
  })
  assert.equal(
    legacyRedirect('/agents/sql-helper', '', ''),
    '/agents?agent=sql-helper',
  )
  assert.equal(legacyRedirect('/agents', '', ''), null)
  assert.equal(matchRoute('/agents/Bad Id').name, 'not-found')
})

test('canonical tags use agentlemon.dev with no trailing slash; account pages are noindex', () => {
  const t = (path: string) => seoTagsFor(matchRoute(path), path)
  assert.deepEqual(t('/'), {
    canonical: 'https://agentlemon.dev/',
    noindex: false,
  })
  assert.equal(t('/agents/').canonical, 'https://agentlemon.dev/agents')
  assert.equal(t('/academy/').canonical, 'https://agentlemon.dev/academy')
  assert.equal(
    t('/skills/pdf-forms').canonical,
    'https://agentlemon.dev/skills/pdf-forms',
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
