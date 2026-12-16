import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import HelixScene, {
  createHelix,
  helixPalette,
  type HelixElements,
  type HelixEnv,
  type HelixPalette,
  type HelixStage,
} from '../src/components/home/HelixScene'
import { DEFAULT_THEME } from '../src/theme/themes'
import { ThemeProvider } from '../src/theme/ThemeProvider'

const ROOT = resolve(import.meta.dirname, '..')

/** A 2D context that records how many dots and words it was asked to draw. */
function fakeContext() {
  const calls = { drawImage: 0, fillText: [] as string[], clearRect: 0 }
  const noop = () => {}
  const ctx = {
    calls,
    setTransform: noop,
    clearRect: () => void calls.clearRect++,
    drawImage: () => void calls.drawImage++,
    fillText: (text: string) => void calls.fillText.push(text),
    strokeText: noop,
    beginPath: noop,
    arc: noop,
    stroke: noop,
    fill: noop,
    fillRect: noop,
    moveTo: noop,
    lineTo: noop,
    createRadialGradient: () => ({ addColorStop: noop }),
    globalAlpha: 1,
    font: '',
    letterSpacing: '',
    lineWidth: 1,
    fillStyle: '',
    strokeStyle: '',
  }
  return ctx
}

function fakeCanvas() {
  const ctx = fakeContext()
  return {
    ctx,
    canvas: {
      width: 0,
      height: 0,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement,
  }
}

function box(left: number, top: number, width: number, height: number) {
  return {
    getBoundingClientRect: () => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
    }),
  } as unknown as HTMLElement
}

/** Window and document fakes that count listeners and animation frames. */
function fakeEnv({ reduced = false, withObserver = true } = {}) {
  const listeners = new Map<string, number>()
  const count = (key: string, delta: number) =>
    listeners.set(key, (listeners.get(key) ?? 0) + delta)
  const target = (prefix: string) => ({
    addEventListener: (type: string) => count(`${prefix}:${type}`, 1),
    removeEventListener: (type: string) => count(`${prefix}:${type}`, -1),
  })
  let nextHandle = 1
  const frames = new Map<number, (now: number) => void>()
  let now = 0
  const observers: {
    callback: (entries: { isIntersecting: boolean }[]) => void
    observed: number
    disconnected: boolean
  }[] = []
  class FakeIntersectionObserver {
    record: (typeof observers)[number]
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      this.record = { callback, observed: 0, disconnected: false }
      observers.push(this.record)
    }
    observe() {
      this.record.observed++
    }
    disconnect() {
      this.record.disconnected = true
    }
  }
  const media = { matches: reduced, ...target('media') }
  const doc = {
    hidden: false,
    createElement: () => fakeCanvas().canvas,
    ...target('doc'),
  }
  const win = {
    devicePixelRatio: 3,
    requestAnimationFrame: (callback: (now: number) => void) => {
      const handle = nextHandle++
      frames.set(handle, callback)
      return handle
    },
    cancelAnimationFrame: (handle: number) => void frames.delete(handle),
    matchMedia: () => media,
    IntersectionObserver: withObserver ? FakeIntersectionObserver : undefined,
    ...target('win'),
  }
  /** Runs every pending frame once, like one browser repaint. */
  const tick = () => {
    now += 16
    const pending = [...frames.entries()]
    frames.clear()
    for (const [, callback] of pending) callback(now)
    return pending.length
  }
  const show = (isIntersecting: boolean) => {
    for (const o of observers) o.callback([{ isIntersecting }])
  }
  return {
    env: { win, doc } as unknown as HelixEnv,
    doc,
    listeners,
    frames,
    observers,
    tick,
    show,
  }
}

/** Desktop: hero text on the left, the slot on the right, buttons under the text. */
function desktopElements(): HelixElements & {
  ctx: ReturnType<typeof fakeContext>
} {
  const { canvas, ctx } = fakeCanvas()
  return {
    ctx,
    canvas,
    section: box(0, 64, 1440, 688),
    heroText: box(160, 220, 540, 330),
    heroSlot: box(732, 160, 548, 520),
    cta: box(160, 502, 320, 48),
  }
}

const palette: HelixPalette = helixPalette(DEFAULT_THEME)

function start(
  options: {
    reduced?: boolean
    withObserver?: boolean
    stage?: HelixStage
  } = {},
) {
  const fake = fakeEnv(options)
  const el = desktopElements()
  const helix = createHelix(el, fake.env, {
    palette,
    stage: options.stage ?? 'hover',
  })
  return { ...fake, el, helix }
}

test('the helix mounts, animates on screen, and unmounts cleanly', () => {
  const { helix, listeners, observers, tick, show, frames, el } = start()
  // Nothing runs until the hero is known to be on screen.
  assert.equal(helix.running, false)
  assert.equal(observers.length, 1)
  assert.equal(observers[0].observed, 1)
  show(true)
  assert.equal(helix.running, true)
  assert.equal(tick(), 1)
  assert.equal(tick(), 1, 'keeps animating')
  assert.ok(el.ctx.calls.drawImage > 50, 'drew the strand and the dust')
  // Device pixel ratio capped at 2.
  assert.equal(el.canvas.width, 1440 * 2)
  assert.equal(el.canvas.height, 688 * 2)
  for (const [key, n] of listeners) assert.equal(n, 1, `${key} added once`)

  helix.destroy()
  assert.equal(helix.running, false)
  assert.equal(frames.size, 0, 'no frame left scheduled')
  assert.equal(observers[0].disconnected, true)
  for (const [key, n] of listeners) assert.equal(n, 0, `${key} removed`)
  // Events after unmount do nothing.
  show(true)
  assert.equal(frames.size, 0)
})

test('the helix stops off screen and in a hidden tab, and restarts on return', () => {
  const { helix, tick, show, doc } = start()
  show(true)
  tick()
  assert.equal(helix.running, true)
  show(false)
  assert.equal(helix.running, false, 'off screen: no frames')
  assert.equal(tick(), 0)
  show(true)
  assert.equal(helix.running, true, 'back on screen')
  doc.hidden = true
  // The visibilitychange handler is private, so a hidden tab is checked at
  // the next frame: it draws and schedules nothing more.
  tick()
  assert.equal(helix.running, false, 'hidden tab: no frames')
  helix.destroy()
})

test('with reduced motion it draws the full council once and does not animate', () => {
  const { helix, tick, show, el } = start({ reduced: true })
  // One frame is drawn even before the observer reports.
  assert.equal(tick(), 1)
  assert.equal(helix.running, false, 'no second frame')
  assert.deepEqual(
    el.ctx.calls.fillText,
    ['SKILLS', 'AGENTS', 'COUNCIL', 'SKILLS + AGENTS'],
    'all three pointers, fully formed',
  )
  show(true)
  tick()
  assert.equal(tick(), 0, 'still not animating')
  // A theme change redraws once.
  helix.setPalette({ ...palette, dark: true, ink: [246, 246, 246] })
  assert.equal(tick(), 1)
  assert.equal(tick(), 0)
  helix.destroy()
})

test('the loose stage shows only the SKILLS and AGENTS pointers', () => {
  const { helix, tick, show, el } = start({ stage: 'loose' })
  show(true)
  tick()
  assert.deepEqual(el.ctx.calls.fillText, ['SKILLS', 'AGENTS'])
  el.ctx.calls.fillText.length = 0
  helix.setStage('council')
  tick()
  assert.ok(el.ctx.calls.fillText.includes('COUNCIL'))
  helix.destroy()
})

test('without IntersectionObserver it still animates and cleans up', () => {
  const { helix, tick, listeners } = start({ withObserver: false })
  assert.equal(helix.running, true)
  tick()
  helix.destroy()
  for (const [key, n] of listeners) assert.equal(n, 0, `${key} removed`)
})

test('on a phone the strand has no labels', () => {
  const fake = fakeEnv()
  const el = desktopElements()
  el.heroSlot = box(0, 0, 0, 0)
  const helix = createHelix(el, fake.env, { palette, stage: 'council' })
  fake.show(true)
  fake.tick()
  assert.deepEqual(el.ctx.calls.fillText, [])
  assert.ok(el.ctx.calls.drawImage > 20)
  helix.destroy()
})

test('the canvas is decorative and never takes the pointer', () => {
  const refs = {
    section: { current: null },
    heroText: { current: null },
    heroSlot: { current: null },
    cta: { current: null },
  }
  const html = renderToStaticMarkup(
    createElement(ThemeProvider, null, createElement(HelixScene, { refs })),
  )
  assert.match(
    html,
    /^<canvas aria-hidden="true" class="[^"]*pointer-events-none[^"]*absolute/,
  )
})

test('the palette follows the theme', () => {
  assert.equal(helixPalette(DEFAULT_THEME).dark, false)
  const dark = helixPalette('t5')
  assert.equal(dark.dark, true)
  assert.ok(dark.ink[0] > 200)
})

test('each theme gives the helix its own skill and agent colors', () => {
  const t1 = helixPalette('t1').items
  const t2 = helixPalette('t2').items
  assert.equal(t1.skill, '15,108,189')
  assert.equal(t1.agent, '196,49,75')
  assert.equal(t2.skill, '250,214,40')
  assert.equal(t2.agent, '97,66,255')
})

test('the lemon press is gone', () => {
  const css = readFileSync(join(ROOT, 'src', 'index.css'), 'utf8')
  assert.doesNotMatch(css, /lp-|home-glass|nebula/)
  const hero = readFileSync(join(ROOT, 'src', 'components', 'Hero.tsx'), 'utf8')
  assert.doesNotMatch(hero, /atom|LemonPress/i)
  // Light-theme SKILLS uses the darker lemon that passes on cream.
  const themes = readFileSync(join(ROOT, 'src', 'theme', 'themes.ts'), 'utf8')
  assert.match(themes, /'#715a00'/)
})
