import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  appendChatItemLink,
  chatItemRefs,
  chatParts,
  searchChatShareItems,
  trimChatText,
} from '../src/lib/chat'

test('chat links keep plain text and punctuation and display the real external domain', () => {
  const text =
    '<b>Hey</b> (https://example.test/watch?v=1).\nSee /about or /agents/sql-helper.'
  const parts = chatParts(text)
  assert.equal(
    parts.map((part) => (typeof part === 'string' ? part : part.text)).join(''),
    text,
  )
  assert.deepEqual(
    parts.filter((part) => typeof part !== 'string'),
    [
      {
        text: 'https://example.test/watch?v=1',
        href: 'https://example.test/watch?v=1',
        domain: 'example.test',
      },
      { text: '/about', href: '/about' },
      {
        text: '/agents/sql-helper',
        href: '/agents/sql-helper',
        item: { kind: 'agent', id: 'sql-helper' },
      },
    ],
  )
})

test('chat cards recognize only published, deduplicated local links', () => {
  const longId = 'long-skill-'.repeat(14) + 'example'
  const known = new Set([
    'agent:sql-helper',
    `skill:${longId}`,
    'council:team',
    'skill:fourth',
  ])
  const links = [
    'https://example.test/agents/sql-helper',
    '/skills/unpublished',
    'https://agentlemon.web.app/agents/sql-helper',
    '/agents/sql-helper',
    `https://agentlemon.web.app/skills/${longId}`,
    '/councils/team',
    '/skills/fourth',
  ].join(' ')
  assert.deepEqual(chatItemRefs(links, known), [
    { kind: 'agent', id: 'sql-helper' },
    { kind: 'skill', id: longId },
    { kind: 'council', id: 'team' },
  ])
})

test('unsafe URL forms cannot turn into clickable links or public catalog cards', () => {
  const text =
    'javascript:alert(1) //elsewhere.test https://agentlemon.web.app//elsewhere.test https://agentlemon.web.app@elsewhere.test/skills/pdf /agents\\/elsewhere.test'
  assert.deepEqual(chatParts(text), [text])
  assert.deepEqual(
    chatParts('https://agentlemon.web.app.elsewhere.test/skills/pdf'),
    [
      {
        text: 'https://agentlemon.web.app.elsewhere.test/skills/pdf',
        href: 'https://agentlemon.web.app.elsewhere.test/skills/pdf',
        domain: 'agentlemon.web.app.elsewhere.test',
      },
    ],
  )
})

test('chat text trims invisible edge characters the rules refuse', () => {
  assert.equal(trimChatText('\u200b\u200b'), '')
  assert.equal(trimChatText(' \u200bhello\ufeff\u200f\n'), 'hello')
  assert.equal(trimChatText('a\u200db'), 'a\u200db')
  assert.equal(trimChatText('👩‍💻'), '👩‍💻')
})

test('share picker finds public items and adds a link that renders as a card', () => {
  const item = (
    kind: 'agent' | 'skill' | 'council',
    id: string,
    likes: number,
  ) => ({
    kind,
    id,
    name: id.replace(/-/g, ' '),
    description: 'Helps with notes',
    authorHandle: 'sam',
    likes,
    updatedAt: 0,
    to: '',
  })
  const items = [
    item('skill', 'study-planner', 2),
    item('agent', 'study-coach', 9),
    item('council', 'job-search', 1),
  ]
  assert.deepEqual(
    searchChatShareItems(items, 'study', 'all').map((entry) => entry.id),
    ['study-coach', 'study-planner'],
  )
  assert.deepEqual(
    searchChatShareItems(items, '', 'skill').map((entry) => entry.id),
    ['study-planner'],
  )
  assert.equal(searchChatShareItems(items, 'zzz', 'all').length, 0)
  const text = appendChatItemLink('Try this  ', items[1])
  assert.equal(text, 'Try this\n/agents/study-coach')
  assert.deepEqual(chatItemRefs(text, new Set(['agent:study-coach'])), [
    { kind: 'agent', id: 'study-coach' },
  ])
  assert.equal(appendChatItemLink('', items[0]), '/skills/study-planner')
})
