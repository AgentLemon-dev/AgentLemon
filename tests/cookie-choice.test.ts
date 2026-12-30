import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import {
  COOKIE_CHOICE_KEY,
  canRemember,
  readCookieChoice,
  saveCookieChoice,
  subscribeCookieChoice,
} from '../src/lib/cookieChoice'

function memoryStorage(values: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(values))
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  } as Storage
}
const blocked = {
  getItem() {
    throw new Error('blocked')
  },
  setItem() {
    throw new Error('blocked')
  },
  removeItem() {
    throw new Error('blocked')
  },
} as unknown as Storage

beforeEach(() => {
  Object.assign(globalThis, { window: new EventTarget() })
  saveCookieChoice('deny', memoryStorage()) // forget any unsaved answer
})

test('no answer, a damaged answer or an old version all count as not asked', () => {
  assert.equal(readCookieChoice(memoryStorage()), null)
  for (const value of [
    '{',
    'null',
    '"allow"',
    '{"v":1,"choice":"yes"}',
    '{"v":0,"choice":"allow"}',
  ])
    assert.equal(
      readCookieChoice(memoryStorage({ [COOKIE_CHOICE_KEY]: value })),
      null,
      value,
    )
})

test('both answers are remembered', () => {
  const storage = memoryStorage()
  for (const choice of ['allow', 'deny'] as const) {
    saveCookieChoice(choice, storage)
    assert.equal(readCookieChoice(storage), choice)
  }
})

test('with storage blocked nobody is asked, and an answer holds for the page', () => {
  assert.equal(canRemember(memoryStorage()), true)
  assert.equal(canRemember(blocked), false)
  assert.equal(readCookieChoice(blocked), null)
  saveCookieChoice('allow', blocked)
  assert.equal(readCookieChoice(blocked), 'allow')
  saveCookieChoice('deny', blocked)
  assert.equal(readCookieChoice(blocked), 'deny')
})

test('a no that cannot be saved still beats an older saved yes', () => {
  const full = memoryStorage()
  saveCookieChoice('allow', full)
  full.setItem = () => {
    throw new Error('quota')
  }
  saveCookieChoice('deny', full)
  assert.equal(readCookieChoice(full), 'deny')
})

test('changes here, in another tab and after Back are announced', () => {
  let calls = 0
  const stop = subscribeCookieChoice(() => calls++)
  const storageEvent = (key: string | null) =>
    window.dispatchEvent(Object.assign(new Event('storage'), { key }))
  saveCookieChoice('allow', memoryStorage())
  assert.equal(calls, 1)
  storageEvent(COOKIE_CHOICE_KEY)
  storageEvent(null)
  assert.equal(calls, 3)
  storageEvent('something.else')
  assert.equal(calls, 3)
  window.dispatchEvent(new Event('pageshow'))
  assert.equal(calls, 4)
  stop()
  storageEvent(COOKIE_CHOICE_KEY)
  assert.equal(calls, 4)
})
