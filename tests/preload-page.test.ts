import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { preloadablePage, whenIdle } from '../src/lib/preloadPage'

const Hello = () => createElement('h1', null, 'Hello')

test('a preloaded page renders at once and is downloaded only once', async () => {
  let loads = 0
  const Page = preloadablePage(async () => {
    loads++
    return { default: Hello }
  })
  await Page.preload()
  await Page.preload()
  assert.equal(loads, 1)
  // This renderer cannot wait, so a page behind lazy() would fail here.
  assert.equal(renderToStaticMarkup(createElement(Page)), '<h1>Hello</h1>')
})

test('a failed background download is silent and can be tried again', async () => {
  let loads = 0
  const Page = preloadablePage(async () => {
    if (++loads === 1)
      throw new TypeError('Failed to fetch dynamically imported module')
    return { default: Hello }
  })
  await Page.preload()
  await Page.preload()
  assert.equal(loads, 2)
  assert.equal(renderToStaticMarkup(createElement(Page)), '<h1>Hello</h1>')
})

test('background downloads wait for the page, and respect data saving', () => {
  const saved = ['window', 'document', 'navigator'].map(
    (name) =>
      [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  )
  const set = (name: string, value: unknown) =>
    Object.defineProperty(globalThis, name, { value, configurable: true })
  const window = Object.assign(new EventTarget(), {
    requestIdleCallback: (run: () => void) => (run(), 1),
    cancelIdleCallback: () => {},
    clearTimeout: () => {},
  })
  try {
    let runs = 0
    set('window', window)
    set('document', { readyState: 'loading' })
    set('navigator', {})
    whenIdle(() => runs++)
    assert.equal(runs, 0)
    window.dispatchEvent(new Event('load'))
    assert.equal(runs, 1)

    whenIdle(() => runs++)()
    window.dispatchEvent(new Event('load'))
    assert.equal(runs, 1, 'cancelled')

    set('document', { readyState: 'complete' })
    set('navigator', { connection: { saveData: true } })
    whenIdle(() => runs++)
    assert.equal(runs, 1, 'data saver')
  } finally {
    for (const [name, descriptor] of saved)
      if (descriptor) Object.defineProperty(globalThis, name, descriptor)
      else delete (globalThis as Record<string, unknown>)[name]
  }
})
