import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  analyticsPage,
  outsideReferrer,
  publicItemOf,
} from '../src/lib/analyticsPage'
import { matchRoute } from '../src/router/routes'

/** What is sent for an address, with every id treated as public. */
function sent(address: string, isPublic = true) {
  const { pathname, search } = new URL(address, 'https://agentlemon.dev')
  const route = matchRoute(pathname)
  return analyticsPage(route, isPublic && publicItemOf(route, search) !== null)
}

test('public pages are sent as themselves', () => {
  for (const path of [
    '/',
    '/agents',
    '/skills',
    '/councils',
    '/about',
    '/academy',
    '/enterprise',
    '/terms',
    '/privacy',
    '/report-bug',
    '/report-content',
    '/agents/exam-prep-coach',
    '/skills/some-skill',
    '/councils/some-council',
  ])
    assert.equal(sent(path)?.path, path)
  assert.equal(sent('/agents/exam-prep-coach')?.title, 'exam-prep-coach')
})

test('private names, usernames and typed words are never sent', () => {
  const secrets = ['my-secret-plan', 'jane-doe', 'hidden', 'edit', 'state']
  for (const [address, isPublic] of [
    ['/agents/my-secret-plan', false],
    ['/skills/my-secret-plan', false],
    ['/councils/my-secret-plan', false],
    ['/councils/my-secret-plan?mine', true],
    ['/councils/my-secret-plan?shared=1', true],
    ['/councils/member/agent/my-secret-plan/1.0.0', true],
    ['/stacks/my-secret-plan', true],
    ['/rooms/my-secret-plan', true],
    ['/u/jane-doe', true],
    ['/studio?edit=my-secret-plan', true],
    ['/skills/new?edit=my-secret-plan', true],
    ['/agents?agent=my-secret-plan', true],
    ['/search?q=hidden+words', true],
    ['/typo/my-secret-plan', true],
  ] as const) {
    const page = JSON.stringify(sent(address, isPublic))
    assert.notEqual(page, 'null', address)
    for (const secret of secrets)
      assert.ok(!page.includes(secret), `${address} leaks ${secret}`)
  }
})

test('the approval page and the admin pages are not counted at all', () => {
  for (const address of [
    '/connect?state=abc',
    '/review',
    '/admin/demo-requests',
    '/admin/bug-reports',
    '/admin/content-reports',
  ])
    assert.equal(sent(address), null, address)
})

test('only the name of the site someone came from is sent', () => {
  const origin = 'https://agentlemon.dev'
  assert.equal(
    outsideReferrer('https://www.reddit.com/r/x/?q=private', origin),
    'https://www.reddit.com/',
  )
  for (const none of ['', 'nonsense', `${origin}/u/jane-doe`, 'about:blank'])
    assert.equal(outsideReferrer(none, origin), '')
})
