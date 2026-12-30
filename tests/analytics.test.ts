import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

const ID = 'G-TEST000000'
const FLAG = `ga-disable-${ID}`
let scripts: { src: string; async: boolean }[]
let cookies: Map<string, string>
let log: string[]
let win: Record<string, unknown> & { dataLayer?: ArrayLike<unknown>[] }
let analytics: typeof import('../src/lib/analytics')
let load = 0

beforeEach(async () => {
  scripts = []
  log = []
  cookies = new Map()
  const values: Record<string, unknown> = {
    location: { origin: 'https://agentlemon.dev', hostname: 'agentlemon.dev' },
  }
  win = new Proxy(values, {
    set(target, key, value) {
      if (key === FLAG) log.push(`flag ${value}`)
      target[key as string] = value
      return true
    },
  }) as typeof win
  Object.assign(globalThis, {
    window: win,
    document: {
      referrer: 'https://www.reddit.com/r/agents?secret=1',
      head: { appendChild: (script: never) => scripts.push(script) },
      createElement: () => ({}),
      get cookie() {
        return [...cookies].map(([k, v]) => `${k}=${v}`).join('; ')
      },
      set cookie(text: string) {
        log.push(`cookie ${text}`)
        cookies.delete(text.split('=')[0])
      },
    },
  })
  // A fresh copy each time: the module remembers that it has started.
  analytics = await import(`../src/lib/analytics?load=${load++}`)
})

const queue = () =>
  [...(win.dataLayer ?? [])].map((entry) => [...Array.from(entry)])
const page = (path: string) => ({ path, title: path })

test('the id is used only on our own addresses', () => {
  const { measurementId } = analytics
  assert.equal(measurementId(ID, 'agentlemon.dev', false), ID)
  assert.equal(measurementId(ID, 'agentlemon.web.app', false), ID)
  assert.equal(measurementId(ID, 'localhost', true), ID)
  for (const [raw, host, emulator] of [
    [undefined, 'agentlemon.dev', false],
    ['', 'agentlemon.dev', false],
    ['UA-1', 'agentlemon.dev', false],
    [ID, 'agentlemon--preview.web.app', false],
    [ID, 'localhost', false],
    [ID, 'agentlemon.dev', true],
  ] as const)
    assert.equal(measurementId(raw, host, emulator), null)
})

test('nothing exists before the first page is sent', () => {
  assert.equal(scripts.length, 0)
  assert.equal(win.dataLayer, undefined)
})

test('the first page sets safe values before Google can run', () => {
  analytics.sendPage(ID, page('/agents'))
  assert.deepEqual(
    queue().map(([name]) => name),
    ['consent', 'set', 'js', 'config', 'event'],
  )
  assert.equal(
    Object.prototype.toString.call(win.dataLayer![0]),
    '[object Arguments]',
  )
  const [consent, set, , config] = queue()
  assert.deepEqual(consent[2], {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  })
  assert.deepEqual(set[1], {
    page_location: 'https://agentlemon.dev/agents',
    page_title: '/agents',
    page_referrer: 'https://www.reddit.com/',
  })
  assert.deepEqual(config[2], {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  })
  assert.equal(scripts.length, 1)
  assert.equal(
    scripts[0].src,
    `https://www.googletagmanager.com/gtag/js?id=${ID}`,
  )
})

test('later pages reuse the script, and a repeat is sent once', () => {
  analytics.sendPage(ID, page('/agents'))
  analytics.sendPage(ID, page('/agents'))
  assert.equal(queue().length, 5)
  analytics.sendPage(ID, page('/skills'))
  assert.equal(scripts.length, 1)
  assert.deepEqual(queue().slice(5), [
    [
      'set',
      {
        page_location: 'https://agentlemon.dev/skills',
        page_title: '/skills',
        page_referrer: 'https://agentlemon.dev/agents',
      },
    ],
    ['event', 'page_view'],
  ])
})

test('stopping turns Google off first, then removes only its cookies', () => {
  cookies = new Map([
    ['_ga', '1'],
    ['_ga_TEST000000', '2'],
    ['keep', '3'],
  ])
  analytics.sendPage(ID, page('/agents'))
  log = []
  analytics.stopAnalytics(ID)
  assert.equal(log[0], 'flag true')
  assert.deepEqual([...cookies.keys()], ['keep'])
  assert.ok(log.some((line) => line.includes('domain=.agentlemon.dev')))
  assert.equal(queue().length, 5)
})

test('allowing again counts the same page again, without a second script', () => {
  analytics.sendPage(ID, page('/agents'))
  analytics.stopAnalytics(ID)
  analytics.sendPage(ID, page('/agents'))
  assert.equal(win[FLAG], false)
  assert.equal(scripts.length, 1)
  assert.equal(queue().length, 7)
})

test('a page that is not counted only pauses', () => {
  cookies = new Map([['_ga', '1']])
  analytics.sendPage(ID, page('/agents'))
  analytics.pauseAnalytics(ID)
  assert.equal(win[FLAG], true)
  assert.equal(cookies.size, 1)
})
