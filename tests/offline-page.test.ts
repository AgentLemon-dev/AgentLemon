import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'

const swSource = readFileSync(resolve('public/sw.js'), 'utf8')

type Handler = (event: unknown) => void

/** Runs public/sw.js against a fake worker scope and returns what it did. */
function runWorker(network: (url: string) => Promise<unknown>) {
  const handlers: Record<string, Handler> = {}
  const stored = new Map<string, unknown>()
  const cache = {
    add: async (request: { url: string }) => {
      stored.set(new URL(request.url).pathname, { offline: true })
    },
    match: async (url: string) => stored.get(url),
  }
  const scope = {
    location: { origin: 'https://agentlemon.test' },
    registration: {},
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
    addEventListener: (name: string, fn: Handler) => (handlers[name] = fn),
  }
  const sandbox = {
    self: scope,
    caches: {
      open: async () => cache,
      keys: async () => ['agentlemon-offline-v1', 'old-cache'],
      delete: async (key: string) => stored.set(`deleted:${key}`, true),
    },
    Request: class {
      url: string
      constructor(url: string) {
        this.url = new URL(url, 'https://agentlemon.test').href
      }
    },
    Response: { error: () => ({ error: true }) },
    URL,
    fetch: (request: { url: string }) => network(request.url),
  }
  vm.runInNewContext(swSource, sandbox)
  return { handlers, stored }
}

async function visit(
  w: ReturnType<typeof runWorker>,
  url: string,
  mode = 'navigate',
) {
  let answer: Promise<unknown> | undefined
  w.handlers.fetch({
    request: { url, mode },
    respondWith: (p: Promise<unknown>) => (answer = p),
  })
  return answer ? await answer : 'passed-through'
}

test('online page visits come from the network, never from a cache', async () => {
  const w = runWorker(async (url) => ({ fromNetwork: url }))
  await w.handlers.install({ waitUntil: (p: Promise<unknown>) => p })
  assert.deepEqual(await visit(w, 'https://agentlemon.test/skills'), {
    fromNetwork: 'https://agentlemon.test/skills',
  })
})

test('a failed page visit shows the offline page', async () => {
  const w = runWorker(async () => {
    throw new TypeError('Failed to fetch')
  })
  await new Promise((r) =>
    w.handlers.install({ waitUntil: (p: Promise<unknown>) => p.then(r) }),
  )
  assert.deepEqual(await visit(w, 'https://agentlemon.test/skills'), {
    offline: true,
  })
})

test('only page visits are handled; files, data and sign-in are left alone', async () => {
  const w = runWorker(async () => {
    throw new TypeError('Failed to fetch')
  })
  assert.equal(
    await visit(w, 'https://agentlemon.test/assets/x.js', 'cors'),
    'passed-through',
  )
  assert.equal(
    await visit(w, 'https://agentlemon.test/__/auth/handler'),
    'passed-through',
  )
  assert.equal(await visit(w, 'https://other.test/page'), 'passed-through')
})

test('the worker stores one fixed page and nothing else', () => {
  assert.match(swSource, /OFFLINE_URL = '\/offline\.html'/)
  assert.equal((swSource.match(/cache\.(add|put|addAll)\(/g) ?? []).length, 1)
})

test('the offline page is self-contained and holds no account data', () => {
  const html = readFileSync(resolve('public/offline.html'), 'utf8')
  assert.match(html, /You are offline/)
  assert.match(html, /id="retry"/)
  assert.doesNotMatch(html, /<link[^>]+href=|<script[^>]+src=|<img/i)
  assert.doesNotMatch(html, /localStorage|sessionStorage|indexedDB|firebase/i)
})

test('hosting never keeps an old worker or offline page', () => {
  const config = JSON.parse(readFileSync(resolve('firebase.json'), 'utf8'))
  for (const site of config.hosting) {
    const rule = site.headers.find((h: { source: string }) =>
      h.source.includes('sw.js'),
    )
    assert.ok(rule, site.site)
    assert.equal(rule.headers[0].value, 'no-cache')
  }
})
