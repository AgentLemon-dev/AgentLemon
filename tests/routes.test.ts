import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  agentIdAt,
  legacyRedirect,
  matchRoute,
  routeTitle,
  SIGNED_IN_ROUTES,
} from '../src/router/routes'

test('static pages match, with or without one trailing slash', () => {
  for (const [path, name] of [
    ['/', 'home'],
    ['', 'home'],
    ['/index.html', 'home'],
    ['/agents', 'agents'],
    ['/agents/', 'agents'],
    ['/search', 'search'],
    ['/search/', 'search'],
    ['/about', 'about'],
    ['/about/', 'about'],
    ['/report-bug', 'bug-report'],
    ['/me', 'me'],
    ['/me/', 'me'],
    ['/settings', 'settings'],
    ['/settings/', 'settings'],
    ['/find-people', 'find-people'],
    ['/find-people/', 'find-people'],
    ['/friends', 'find-people'],
    ['/connections', 'connections'],
    ['/studio', 'studio'],
    ['/review', 'review'],
    ['/admin/demo-requests', 'demo-requests'],
    ['/admin/bug-reports', 'bug-reports'],
    ['/report-content', 'content-report'],
    ['/admin/content-reports', 'content-reports'],
    ['/terms', 'terms'],
    ['/terms/', 'terms'],
    ['/privacy', 'privacy'],
    ['/review/', 'review'],
    ['/suggestions', 'suggestions'],
    ['/suggestions/', 'suggestions'],
    ['/academy', 'academy'],
    ['/academy/', 'academy'],
  ] as const) {
    assert.deepEqual(matchRoute(path), { name, params: {} }, path)
  }
})

test('Agents and Search have titles, and Settings is open to signed-out visitors', () => {
  assert.equal(routeTitle(matchRoute('/agents')), 'Agents · AgentLemon')
  assert.equal(routeTitle(matchRoute('/search')), 'Search · AgentLemon')
  assert.equal(routeTitle(matchRoute('/settings')), 'Settings · AgentLemon')
  assert.equal(
    routeTitle(matchRoute('/report-bug')),
    'Report a bug · AgentLemon',
  )
  assert.equal(
    routeTitle(matchRoute('/admin/bug-reports')),
    'Bug reports · AgentLemon',
  )
  assert.ok(SIGNED_IN_ROUTES.includes('bug-reports'))
  assert.equal(
    routeTitle(matchRoute('/terms')),
    'Terms of Service · AgentLemon',
  )
  assert.equal(
    routeTitle(matchRoute('/privacy')),
    'Privacy Policy · AgentLemon',
  )
  assert.equal(
    routeTitle(matchRoute('/report-content')),
    'Report content · AgentLemon',
  )
  // Reporting and the legal pages work without an account.
  for (const name of ['content-report', 'terms', 'privacy'] as const)
    assert.ok(!SIGNED_IN_ROUTES.includes(name), name)
  assert.ok(!SIGNED_IN_ROUTES.includes('settings'))
  assert.ok(!SIGNED_IN_ROUTES.includes('agents'))
  assert.ok(!SIGNED_IN_ROUTES.includes('search'))
})

test('the old agent links redirect to the clean /agents/<id> address and keep other parameters', () => {
  assert.equal(legacyRedirect('/', '?agent=sql-helper'), '/agents/sql-helper')
  assert.equal(
    legacyRedirect('/', '?utm=x&agent=sql-helper&tab=install', '#top'),
    '/agents/sql-helper?utm=x&tab=install#top',
  )
  assert.equal(legacyRedirect('/index.html', '?agent=a'), '/agents/a')
  // Nothing to redirect: no agent parameter, or not the home page.
  assert.equal(legacyRedirect('/', ''), null)
  assert.equal(legacyRedirect('/', '?utm=x'), null)
  assert.equal(legacyRedirect('/agents', '?agent=a'), '/agents/a')
  assert.equal(legacyRedirect('/agents/a', '?agent=b'), null)
  assert.equal(agentIdAt('/agents/a', ''), 'a')
  assert.equal(agentIdAt('/agents', '?agent=a'), 'a')
  assert.equal(agentIdAt('/agents', '?q=a'), null)
  assert.equal(legacyRedirect('/skills', '?agent=a'), null)
})

test('profiles match valid handles only', () => {
  assert.deepEqual(matchRoute('/u/ada-lovelace'), {
    name: 'profile',
    params: { handle: 'ada-lovelace' },
  })
  assert.deepEqual(matchRoute('/u/abc/'), {
    name: 'profile',
    params: { handle: 'abc' },
  })
  for (const bad of [
    '/u/',
    '/u',
    '/u/ab', // too short
    '/u/Ada', // uppercase
    '/u/-abc', // leading hyphen
    '/u/abc-', // trailing hyphen
    '/u/a%20bc', // whitespace
    '/u/%E0%A4%A', // malformed escape
    `/u/${'a'.repeat(31)}`, // too long
    '/u/abc/agents',
  ]) {
    assert.equal(matchRoute(bad).name, 'not-found', bad)
  }
})

test('unknown paths are not found', () => {
  for (const path of [
    '/nope',
    '/me/extra',
    '/ME',
    '//',
    '/settings//',
    '/friends/x',
  ]) {
    assert.deepEqual(matchRoute(path), { name: 'not-found', params: {} }, path)
  }
})

test('every route has a title and the gated set is exact', () => {
  assert.equal(routeTitle(matchRoute('/')), 'AgentLemon · Achieve More.')
  assert.equal(
    routeTitle(matchRoute('/about')),
    'About AgentLemon · AgentLemon',
  )
  assert.equal(routeTitle(matchRoute('/u/ada')), '@ada · AgentLemon')
  assert.match(routeTitle(matchRoute('/x')), /not found/)
  assert.equal(
    routeTitle(matchRoute('/find-people')),
    'Find people · AgentLemon',
  )
  assert.equal(
    routeTitle(matchRoute('/academy')),
    'What Is an AI Skill? AI Agent and Skills Registry · AgentLemon',
  )
  assert.deepEqual([...SIGNED_IN_ROUTES].sort(), [
    'bug-reports',
    'connections',
    'content-reports',
    'find-people',
    'me',
    'review',
    'room',
    'rooms',
    'skill-upload',
    'stack-settings',
    'stacks',
    'studio',
    'suggestions',
  ])
})

test('skill pages: the list, the upload page, and one page per valid id', () => {
  assert.deepEqual(matchRoute('/skills'), { name: 'skills', params: {} })
  assert.deepEqual(matchRoute('/skills/'), { name: 'skills', params: {} })
  assert.deepEqual(matchRoute('/skills/new'), {
    name: 'skill-upload',
    params: {},
  })
  assert.deepEqual(matchRoute('/skills/pdf-forms'), {
    name: 'skill',
    params: { id: 'pdf-forms' },
  })
  assert.deepEqual(matchRoute('/skills/pdf-forms/'), {
    name: 'skill',
    params: { id: 'pdf-forms' },
  })
  for (const bad of [
    '/skills/PDF',
    '/skills/a_b',
    '/skills/-a',
    '/skills/a/b',
    '/skills/%E0%A4%A',
    '/skills//',
  ])
    assert.equal(matchRoute(bad).name, 'not-found', bad)
  assert.equal(routeTitle(matchRoute('/skills')), 'Skills · AgentLemon')
  assert.equal(
    routeTitle(matchRoute('/skills/new')),
    'Upload a skill · AgentLemon',
  )
  assert.equal(
    routeTitle(matchRoute('/skills/pdf-forms')),
    'pdf-forms · Skills · AgentLemon',
  )
  assert.equal(routeTitle(matchRoute('/me')), 'Profile · AgentLemon')
})

test('stacks routes are signed in and validate the stack id', () => {
  assert.deepEqual(matchRoute('/stacks'), { name: 'stacks', params: {} })
  assert.deepEqual(matchRoute('/stacks/claude-work'), {
    name: 'stack-settings',
    params: { id: 'claude-work' },
  })
  for (const bad of [
    '/stacks/Claude',
    '/stacks/a_b',
    '/stacks/a/b',
    '/stacks/-a',
  ])
    assert.equal(matchRoute(bad).name, 'not-found', bad)
  assert.ok(SIGNED_IN_ROUTES.includes('stacks'))
  assert.ok(SIGNED_IN_ROUTES.includes('stack-settings'))
  assert.equal(routeTitle(matchRoute('/stacks')), 'Stacks · AgentLemon')
  assert.equal(
    routeTitle(matchRoute('/stacks/claude')),
    'claude · Stacks · AgentLemon',
  )
})

test('rooms match the signed-in list and a valid room id', () => {
  assert.deepEqual(matchRoute('/rooms'), { name: 'rooms', params: {} })
  assert.deepEqual(matchRoute('/rooms/finance-markets/'), {
    name: 'room',
    params: { id: 'finance-markets' },
  })
  for (const path of [
    '/rooms/General',
    '/rooms/a/b',
    '/rooms/%2F',
    `/rooms/${'a'.repeat(65)}`,
  ])
    assert.equal(matchRoute(path).name, 'not-found')
  assert.equal(routeTitle(matchRoute('/rooms/general')), 'Rooms · AgentLemon')
})
