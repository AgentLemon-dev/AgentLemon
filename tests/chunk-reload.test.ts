import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  isChunkLoadError,
  reloadForNewVersion,
  reloadForNewVersionIfReachable,
  siteReachable,
  type ReloadStorage,
} from '../src/lib/chunkReload'
import { PageLoadFailed } from '../src/components/PageErrorBoundary'
import { PageHold } from '../src/components/PageShell'

function memory(): ReloadStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  }
}

test('recognises a missing page file in each browser', () => {
  for (const message of [
    'Failed to fetch dynamically imported module: https://agentlemon.web.app/assets/FriendsPage-abc.js',
    'error loading dynamically imported module: https://agentlemon.web.app/assets/FriendsPage-abc.js',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/index-abc.css',
    'Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html". Strict MIME type checking is enforced for module scripts per HTML spec. \'text/html\' is not a valid JavaScript MIME type.',
  ])
    assert.equal(isChunkLoadError(new TypeError(message)), true, message)
  assert.equal(
    isChunkLoadError(new Error('Missing or insufficient permissions.')),
    false,
  )
  assert.equal(isChunkLoadError(null), false)
  assert.equal(
    isChunkLoadError('Failed to fetch dynamically imported module'),
    false,
  )
})

test('reloads once, then refuses inside the window so a truly missing file cannot loop', () => {
  const storage = memory()
  let reloads = 0
  const reload = () => void reloads++
  assert.equal(reloadForNewVersion(storage, 1_000_000, reload), true)
  assert.equal(reloads, 1)
  // The reloaded page fails again a moment later: show the card instead.
  assert.equal(reloadForNewVersion(storage, 1_004_000, reload), false)
  assert.equal(reloads, 1)
  // A later deploy, much later in the same tab, may reload again.
  assert.equal(reloadForNewVersion(storage, 1_060_000, reload), true)
  assert.equal(reloads, 2)
})

test('never reloads without storage to remember the attempt', () => {
  let reloads = 0
  assert.equal(
    reloadForNewVersion(null, 0, () => void reloads++),
    false,
  )
  const broken: ReloadStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error('quota')
    },
  }
  assert.equal(
    reloadForNewVersion(broken, 1_000_000, () => void reloads++),
    false,
  )
  const blocked: ReloadStorage = {
    getItem: () => {
      throw new Error('blocked')
    },
    setItem: () => assert.fail('attempted to write to blocked storage'),
  }
  assert.equal(
    reloadForNewVersion(blocked, 1_000_000, () => void reloads++),
    false,
  )
  assert.equal(reloads, 0)
})

test('a pending Rooms download shows a loading status in the page area', () => {
  const html = renderToStaticMarkup(
    createElement(PageHold, { message: 'Loading rooms…' }),
  )
  assert.match(html, /<main[^>]*>.*role="status"[^>]*>Loading rooms…/)
  assert.match(renderToStaticMarkup(createElement(PageHold)), /Loading page…/)
})

test('the fallback card offers a reload instead of a blank page', () => {
  const html = renderToStaticMarkup(createElement(PageLoadFailed))
  assert.match(html, /role="alert"/)
  assert.match(html, /This page did not load/)
  assert.match(html, />Reload</)
})

test('every routed page sits inside the error boundary', () => {
  const app = readFileSync(resolve('src/App.tsx'), 'utf8')
  assert.match(app, /<PageErrorBoundary key=\{pageKey\}>\s*<Suspense/)
  const main = readFileSync(resolve('src/main.tsx'), 'utf8')
  assert.match(main, /<PageErrorBoundary>\s*<App \/>/)
})

test('a missing hashed asset is not answered with index.html', () => {
  const config = JSON.parse(readFileSync(resolve('firebase.json'), 'utf8'))
  for (const site of config.hosting) {
    const sources = site.rewrites.map((r: { source: string }) => r.source)
    assert.ok(!sources.includes('**'), `${site.site} rewrites every path`)
    assert.ok(sources.includes('!/assets/**'), site.site)
  }
})

test('does not reload while offline, so the person keeps what they were doing', () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: false },
    configurable: true,
  })
  try {
    let reloads = 0
    assert.equal(
      reloadForNewVersion(memory(), 1_000_000, () => void reloads++),
      false,
    )
    assert.equal(reloads, 0)
  } finally {
    if (before) Object.defineProperty(globalThis, 'navigator', before)
    else delete (globalThis as { navigator?: unknown }).navigator
  }
})

test('asks the site before trusting "online": no answer means the card, not a reload', async () => {
  const dead = async () => {
    throw new TypeError('Failed to fetch')
  }
  assert.equal(await siteReachable(dead as unknown as typeof fetch, 50), false)
  const alive = async () => new Response(null, { status: 404 })
  assert.equal(await siteReachable(alive as unknown as typeof fetch, 50), true)

  let reloads = 0
  assert.equal(
    await reloadForNewVersionIfReachable(
      async () => false,
      () => (reloads++, true),
    ),
    false,
  )
  assert.equal(reloads, 0)
  assert.equal(
    await reloadForNewVersionIfReachable(
      async () => true,
      () => (reloads++, true),
    ),
    true,
  )
  assert.equal(reloads, 1)
})
