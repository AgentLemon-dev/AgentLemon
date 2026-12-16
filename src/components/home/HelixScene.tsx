import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { themeById, type ItemColors, type ThemeId } from '@/theme/themes'

type Rgb = readonly [number, number, number]

/** "#rrggbb" to [r, g, b], or null. */
function hexRgb(value: string | undefined): Rgb | null {
  const m = /^#([0-9a-f]{6})$/i.exec(value ?? '')
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
import { useTheme } from '@/theme/ThemeProvider'

/**
 * The home hero's DNA helix, ported from Aidan's design (2026-12-03).
 *
 * Loose skill and agent pairs drift beside the hero text. While the pointer is
 * over the strand they fold into a twisted helix (about 5.4 s): the SKILLS
 * stretch lights up in lemon, the AGENTS pointer moves to its purple stretch,
 * and a green COUNCIL stretch at the bottom takes both. When the pointer
 * leaves, it unwinds in 2 s. Faint dust drifts behind it, the strand fades
 * under the hero text, and it stops just under the two hero buttons.
 *
 * The canvas fills the hero section, behind the text. Positions come from the
 * hero text, the empty hero slot, and the buttons, measured relative to the
 * section. On a phone the slot is hidden: the strand sits behind the text at
 * about 72% across, more faded, with no labels; a tap winds it.
 *
 * It animates only while the hero is on screen and the tab is visible. With
 * reduced motion it draws the fully formed council stage once, and again only
 * on resize or a theme change. No network, no Firestore.
 */

/** 'hover' is the real behavior; the others freeze a stage for tests and screenshots. */
export type HelixStage = 'hover' | 'loose' | 'pairing' | 'council'

export interface HelixPalette {
  dark: boolean
  /** Theme text color, for the neutral dots and pointer lines. */
  ink: Rgb
  /** Theme muted text, for the "SKILLS + AGENTS" caption. */
  inkMuted: string
  /** Skill, agent and council colors for the dots and pointer words. */
  items: ItemColors
}

export interface HelixElements {
  canvas: HTMLCanvasElement
  section: HTMLElement
  heroText: HTMLElement
  heroSlot: HTMLElement | null
  cta: HTMLElement
}

type EventTargetLike = Pick<
  EventTarget,
  'addEventListener' | 'removeEventListener'
>
type MediaQueryLike = EventTargetLike & { matches: boolean }

/** The slice of window and document the helix touches, so tests can fake it. */
export interface HelixEnv {
  win: EventTargetLike & {
    devicePixelRatio?: number
    requestAnimationFrame(callback: (now: number) => void): number
    cancelAnimationFrame(handle: number): void
    matchMedia?(query: string): MediaQueryLike
    IntersectionObserver?: new (
      callback: (entries: { isIntersecting: boolean }[]) => void,
    ) => { observe(target: unknown): void; disconnect(): void }
    ResizeObserver?: new (callback: () => void) => {
      observe(target: unknown): void
      disconnect(): void
    }
  }
  doc: EventTargetLike & {
    hidden: boolean
    createElement(tag: 'canvas'): HTMLCanvasElement
    fonts?: { load(font: string): Promise<unknown> }
  }
}

export interface HelixController {
  setPalette(palette: HelixPalette): void
  setStage(stage: HelixStage): void
  /** Removes every listener and observer and stops the animation. */
  destroy(): void
  /** True while an animation frame is scheduled. */
  readonly running: boolean
}

const TAU = Math.PI * 2
/** Seconds the helix takes to wind up fully. */
const WIND = 5.4

const sm = (x: number) => {
  x = x < 0 ? 0 : x > 1 ? 1 : x
  return x * x * (3 - 2 * x)
}
const cl = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const hs = (i: number, k: number) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453
  return v - Math.floor(v)
}

function makeSprites(doc: HelixEnv['doc'], palette: HelixPalette) {
  const mk = (col: string, rim: string | null, soft = false) => {
    const s = 32
    const cv = doc.createElement('canvas')
    cv.width = cv.height = s
    const g = cv.getContext('2d')
    if (!g) return cv
    if (soft) {
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
      gr.addColorStop(0, `rgba(${col},1)`)
      gr.addColorStop(0.35, `rgba(${col},0.5)`)
      gr.addColorStop(1, `rgba(${col},0)`)
      g.fillStyle = gr
      g.fillRect(0, 0, s, s)
    } else {
      g.beginPath()
      g.arc(s / 2, s / 2, s / 2 - 2, 0, 7)
      g.fillStyle = `rgb(${col})`
      g.fill()
      if (rim) {
        g.lineWidth = 5
        g.strokeStyle = rim
        g.stroke()
      }
    }
    return cv
  }
  const { dark, items } = palette
  const ink = palette.ink.join(',')
  // 0 skill, 2 ink, 4 agent, 6 council; the odd ones are soft glows.
  return [
    mk(items.skill, dark ? null : items.skillRim),
    mk(items.skill, null, true),
    mk(ink, null),
    mk(ink, null, true),
    mk(items.agent, null),
    mk(items.agent, null, true),
    mk(items.council, null),
    mk(items.council, null, true),
  ]
}

const sameColors = (a: HelixPalette, b: HelixPalette) =>
  a.dark === b.dark &&
  a.inkMuted === b.inkMuted &&
  a.items === b.items &&
  a.ink.every((c, i) => c === b.ink[i])

/**
 * Starts the helix on a canvas. Framework free so it can be tested with
 * fakes; `HelixScene` below wires it to React.
 */
export function createHelix(
  el: HelixElements,
  env: HelixEnv,
  initial: { palette: HelixPalette; stage: HelixStage },
): HelixController {
  const { win, doc } = env
  let palette = initial.palette
  let stage = initial.stage
  let sprites = makeSprites(doc, palette)
  let raf = 0
  let destroyed = false
  let t = 0
  let last = 0
  let dt = 0.016
  let T = 0
  let mx: number | null = null
  let my: number | null = null
  let visible = !win.IntersectionObserver
  let cw = -1
  let ch = -1
  let dpr = 1
  const ctx = el.canvas.getContext('2d')
  const far: number[] = []
  const near: number[] = []
  const lit: number[] = []

  const mq = win.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null
  let reduce = !!mq?.matches

  function kick() {
    if (destroyed || !visible || doc.hidden) return
    if (raf === 0) raf = win.requestAnimationFrame(frame)
  }

  function stop() {
    if (raf) win.cancelAnimationFrame(raf)
    raf = 0
    last = 0
  }

  function frame(now: number) {
    raf = 0
    if (destroyed || !ctx) return
    const sec = el.section.getBoundingClientRect()
    const W = Math.max(1, Math.round(sec.width))
    const H = Math.max(1, Math.round(sec.height))
    if (cw !== W || ch !== H) {
      dpr = Math.min(2, win.devicePixelRatio || 1)
      if (W * H * dpr * dpr > 9e6) dpr = Math.max(1, Math.sqrt(9e6 / (W * H)))
      el.canvas.width = Math.round(W * dpr)
      el.canvas.height = Math.round(H * dpr)
      cw = W
      ch = H
    }
    dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016
    last = now
    if (!reduce) t += dt
    draw(ctx, W, H, sec)
    if (!reduce && visible && !doc.hidden && raf === 0)
      raf = win.requestAnimationFrame(frame)
  }

  function draw(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    sec: DOMRect,
  ) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)
    // Every position is relative to the section, which the canvas fills.
    const R = (e: HTMLElement | null) => {
      if (!e) return null
      const r = e.getBoundingClientRect()
      return {
        left: r.left - sec.left,
        right: r.right - sec.left,
        top: r.top - sec.top,
        bottom: r.bottom - sec.top,
        width: r.width,
      }
    }
    const rh = R(el.heroText)
    const rs = R(el.heroSlot)
    const rc = R(el.cta)
    if (!rh || !rc) return
    // The strand lives in the hero only: it stops just under the two buttons.
    const clipY = rc.bottom + 24
    if (clipY < -20) return
    const mobile = !rs || rs.width < 2
    const slot = mobile ? rh : rs
    const labeled = !mobile
    const cx = mobile ? W * 0.72 : slot.left + slot.width / 2
    const Rr = mobile ? 50 : Math.min(92, slot.width * 0.17)
    const topY = slot.top
    const { dark } = palette
    const spreadX = mobile ? W * 0.8 : Math.max(260, slot.width * 0.85)
    const spreadY = 80
    const s = 16
    const pad = 150
    const rot = t * 0.3
    const n = 5
    const sz = mobile ? 1.5 : 1.7
    const anchor = clipY
    const span = clipY - 30 - topY
    const ri = (f: number) => Math.round((topY + span * f - anchor) / s)
    // Three highlighted stretches: skills (lemon side), agents (purple side), council (both).
    const iS0 = ri(0.2)
    const iA0 = ri(0.46)
    const iC0 = ri(0.69)
    const iL = iS0 + 1
    const x0 = rh.right + 20
    const xB = cx - Rr - 22

    // Timeline (seconds), straight into the twisted helix:
    // 0-1.2   the labeled pair folds into its rung (it becomes part of the skills stretch)
    // 1.2-3.8 the other pairs fold in outward from it
    // 1.8-2.4 the skills stretch lights up; 2.0-3.0 the AGENTS pointer moves to its own
    //         stretch lower down, which lights up 2.8-3.4; 3.8-4.6 the council stretch lights up
    // Winds while the pointer is over the strand; unwinds in 2 s when it leaves.
    if (stage !== 'hover')
      T = stage === 'loose' ? 0 : stage === 'pairing' ? 2.6 : WIND
    else if (reduce) T = WIND
    else {
      const py = my == null ? null : my - sec.top
      const px = mx == null ? null : mx - sec.left
      const over =
        py != null &&
        px != null &&
        px >= Math.min(x0, cx - spreadX / 2) - 40 &&
        px <= cx + spreadX / 2 + 40 &&
        py >= topY - 40 &&
        py <= clipY
      T = over ? Math.min(WIND, T + dt) : Math.max(0, T - (dt * WIND) / 2)
    }
    const vS = sm((T - 1.8) / 0.6)
    const vA = sm((T - 2.8) / 0.6)
    const vC = sm((T - 3.8) / 0.8)
    const mA = sm((T - 2.0) / 1.0)

    // Fade under the hero text and out at the top and bottom edges.
    const fl = mobile ? 0.3 : 0.14
    const hx0 = rh.left - 36
    const hx1 = rh.right + 36
    const hy0 = rh.top - 28
    const hy1 = rc.top - 8
    const fade = (x: number, y: number) => {
      const dx = Math.max(hx0 - x, 0, x - hx1)
      const dy = Math.max(hy0 - y, 0, y - hy1)
      return (
        (fl + (1 - fl) * sm(Math.sqrt(dx * dx + dy * dy) / 80)) *
        sm((y + 8) / 48) *
        sm((clipY - y) / 70)
      )
    }
    far.length = 0
    near.length = 0
    lit.length = 0
    const put = (
      x: number,
      y: number,
      z: number,
      size: number,
      a: number,
      col: number,
      keep?: boolean,
    ) => {
      if (x < -12 || x > W + 12 || y < -12 || y > clipY || y > H + 12) return
      if (!keep) a *= fade(x, y)
      if (a < 0.015) return
      if (z < -0.12)
        far.push(
          x,
          y,
          size * (0.82 + 0.15 * (1 + z)),
          a * (0.38 + 0.3 * (1 + z)),
          col,
        )
      else near.push(x, y, size * (1 + 0.22 * z), a * (0.78 + 0.22 * z), col)
    }
    // v: how lit this dot is (0 ink .. 1 its stretch's color); col: lemon, purple or green.
    const dot = (
      x: number,
      y: number,
      z: number,
      size: number,
      a: number,
      v: number,
      col: number,
      keep?: boolean,
    ) => {
      if (v <= 0.01) {
        put(x, y, z, size, a, 2, keep)
        return
      }
      if (v < 0.99) put(x, y, z, size, a * (1 - v), 2, keep)
      if (x < -12 || x > W + 12 || y < -12 || y > clipY || y > H + 12) return
      lit.push(x, y, size * (1 + 1.0 * v) * (0.9 + 0.1 * z), v, col)
    }

    // Dust, hero only.
    const nd = Math.min(480, Math.round((W * H) / 3400))
    for (let d = 0; d < nd; d++) {
      let dxp = hs(d, 11) * W + t * 7 * (hs(d, 12) - 0.5)
      dxp = ((dxp % W) + W) % W
      let dyp = hs(d, 13) * H - t * 4 * (0.3 + hs(d, 14))
      dyp = ((dyp % H) + H) % H
      put(dxp, dyp, hs(d, 15) * 2 - 1, 1.1, dark ? 0.13 : 0.09, 2)
    }

    // The strand: rungs anchored to the section at the bottom of the hero.
    const i0 = Math.floor((-pad - anchor) / s)
    const i1 = 3
    const maxD = Math.max(1, iL - i0, i1 - iL)
    let pSk: { x: number; y: number } | null = null
    let pAgL: { x: number; y: number } | null = null
    let pAgS: { x: number; y: number } | null = null
    for (let i = i0; i <= i1; i++) {
      const y = anchor + i * s
      const isL = labeled && i === iL
      const dd = Math.abs(i - iL) / maxD
      const p =
        i === iL ? cl(T / 1.2) : cl((T - 1.2 - 1.6 * dd - 0.2 * hs(i, 1)) / 0.8)
      const e = sm(p)
      const snap = sm((p - 0.4) / 0.6)
      const inS = i >= iS0 && i < iS0 + 4
      const inA = i >= iA0 && i < iA0 + 4
      const inC = i >= iC0 && i < iC0 + 6
      // Side 0 = skills (lemon), side 1 = agents (purple).
      let v0 = Math.max(inS ? vS : 0, inC ? vC : 0)
      let v1 = Math.max(inA ? vA : 0, inC ? vC : 0)
      if (isL) {
        v0 = Math.max(v0, 1 - sm((T - 1.2) / 0.6))
        v1 = Math.max(v1, 1 - mA)
      }
      const th = rot + i * (TAU / 10)
      const c0 = Math.cos(th)
      const s0 = Math.sin(th)
      const Ax = cx + Rr * c0
      const Az = s0
      const Bx = cx - Rr * c0
      const Bz = -s0
      let phi: number, lcx: number, lcy: number, lz: number, gl: number
      if (isL) {
        // The labeled pair waits on the copy side of the strand: skill left, agent right.
        phi = 0.1 + Math.sin(t * 0.4) * 0.05
        lcx = Math.max(x0 + 70, cx - Rr - 46) + Math.sin(t * 0.5) * 4
        lcy = y + Math.cos(t * 0.45) * 3
        lz = 0.1
        gl = 40
      } else {
        phi = hs(i, 6) * TAU + t * 0.16 * (hs(i, 7) - 0.5)
        lcx =
          cx +
          (hs(i, 2) - 0.5) * spreadX +
          Math.sin(t * 0.3 + hs(i, 4) * TAU) * 14
        lcy =
          y +
          (hs(i, 3) - 0.5) * spreadY +
          Math.cos(t * 0.25 + hs(i, 5) * TAU) * 10
        lz = (hs(i, 9) - 0.5) * 0.8
        gl = 10 + hs(i, 8) * 22
      }
      const ux = Math.cos(phi)
      const uy = Math.sin(phi)
      const hl = Rr * 0.42
      const g = gl * (1 - snap) + 2 * snap
      const gpar = Math.min(0.4, g / (2 * Rr))
      const base = 0.88 + 0.06 * e
      const loose = 1 - e
      for (let side = 0; side < 2; side++) {
        const v = side ? v1 : v0
        const col = inC ? 6 : side ? 4 : 0
        for (let k = -1; k < n; k++) {
          const u = k < 0 ? -0.3 : (k + 0.5) / n
          const back = k < 0
          let vv = back ? 0 : u * (0.5 - gpar / 2)
          if (side) vv = 1 - vv
          const wx = Ax + (Bx - Ax) * vv
          const wz = Az + (Bz - Az) * vv
          const o = (g / 2 + (1 - u) * hl) * (side ? 1 : -1)
          const x = lcx + ux * o + (wx - lcx - ux * o) * e
          const yy = lcy + uy * o + (y - lcy - uy * o) * e
          const z = lz + (wz - lz) * e
          if (back)
            dot(
              x,
              yy,
              z,
              sz * (1.15 + 0.3 * loose),
              base * (0.7 + 0.2 * loose),
              v,
              col,
              isL,
            )
          else
            dot(
              x,
              yy,
              z,
              sz * (isL ? 1.3 : 1 + 0.45 * loose),
              isL ? 1 : base,
              v,
              col,
              isL,
            )
          if (k === 2) {
            if (isL && side === 0) pSk = { x, y: yy }
            if (isL && side === 1) pAgL = { x, y: yy }
            if (labeled && i === iA0 + 1 && side === 1) pAgS = { x, y: yy }
          }
        }
      }
      // Backbones: the two strands run continuously between formed rungs.
      if (e > 0.02) {
        const thn = th + TAU / 10
        const cn = Math.cos(thn)
        const snn = Math.sin(thn)
        const inS2 = i >= iS0 && i < iS0 + 3
        const inA2 = i >= iA0 && i < iA0 + 3
        const inC2 = i >= iC0 && i < iC0 + 5
        const b0 = Math.max(inS2 ? vS : 0, inC2 ? vC : 0)
        const b1 = Math.max(inA2 ? vA : 0, inC2 ? vC : 0)
        for (let q = 1; q < 4; q++) {
          const f = q / 4
          dot(
            Ax + (cx + Rr * cn - Ax) * f,
            y + s * f,
            Az + (snn - Az) * f,
            sz,
            base * 0.8 * e,
            b0,
            inC2 ? 6 : 0,
          )
          dot(
            Bx + (cx - Rr * cn - Bx) * f,
            y + s * f,
            Bz + (-snn - Bz) * f,
            sz,
            base * 0.8 * e,
            b1,
            inC2 ? 6 : 4,
          )
        }
      }
    }

    const sp = sprites
    let j: number, a2: number, s2: number
    for (j = 0; j < far.length; j += 5) {
      s2 = far[j + 2]
      a2 = far[j + 3]
      ctx.globalAlpha = a2 > 1 ? 1 : a2
      ctx.drawImage(
        sp[far[j + 4]],
        far[j] - s2 / 2,
        far[j + 1] - s2 / 2,
        s2,
        s2,
      )
    }
    for (j = 0; j < near.length; j += 5) {
      s2 = near[j + 2] * 1.3
      a2 = near[j + 3]
      ctx.globalAlpha = a2 > 1 ? 1 : a2
      ctx.drawImage(
        sp[near[j + 4]],
        near[j] - s2 / 2,
        near[j + 1] - s2 / 2,
        s2,
        s2,
      )
    }
    for (j = 0; j < lit.length; j += 5) {
      s2 = lit[j + 2] * 1.3
      ctx.globalAlpha = lit[j + 3]
      ctx.drawImage(
        sp[lit[j + 4]],
        lit[j] - s2 / 2,
        lit[j + 1] - s2 / 2,
        s2,
        s2,
      )
    }

    // Pointers: SKILLS on its lemon stretch, AGENTS on its purple stretch lower
    // down, COUNCIL at the bottom.
    const sk = pSk as { x: number; y: number } | null
    const agL = pAgL as { x: number; y: number } | null
    const agS = pAgS as { x: number; y: number } | null
    if (labeled && sk && agL && xB - x0 > 90) {
      const ink = `rgb(${palette.ink.join(',')})`
      const inkM = palette.inkMuted
      // A bold colored word. In cream mode SKILLS is a darker lemon (#715a00,
      // 5.9:1 on cream; the design's #a98800 was 3.0:1).
      const skillCol = palette.items.skillText
      const agentCol = palette.items.agentText
      const councilCol = palette.items.councilText
      const word = (label: string, y0: number, a: number, col: string) => {
        ctx.globalAlpha = a
        ctx.fillStyle = col
        ctx.fillText(label, x0, y0 - 9)
      }
      ctx.font = '700 11px "JetBrains Mono", ui-monospace, monospace'
      if ('letterSpacing' in ctx) ctx.letterSpacing = '1.4px'
      ctx.lineWidth = 1
      const lead = (
        y0: number,
        px: number,
        py: number,
        a: number,
        label: string,
        wcol: string,
        col: string,
      ) => {
        if (a < 0.01) return
        const ang = Math.atan2(py - y0, px - x0)
        ctx.globalAlpha = a * 0.55
        ctx.strokeStyle = ink
        ctx.beginPath()
        ctx.moveTo(x0, y0)
        ctx.lineTo(px - 8 * Math.cos(ang), py - 8 * Math.sin(ang))
        ctx.stroke()
        ctx.globalAlpha = a
        ctx.strokeStyle = col
        ctx.beginPath()
        ctx.arc(px, py, 7, 0, TAU)
        ctx.stroke()
        word(label, y0, a, wcol)
      }
      const yL = anchor + iL * s
      const ySk = yL + (anchor + (iS0 + 1.5) * s - 4 - yL) * sm((T - 1.0) / 0.8)
      lead(
        ySk - 22 * (1 - sm((T - 1.0) / 0.8)),
        sk.x,
        sk.y,
        1,
        'SKILLS',
        skillCol,
        skillCol,
      )
      const tgt =
        agS && mA > 0
          ? { x: agL.x + (agS.x - agL.x) * mA, y: agL.y + (agS.y - agL.y) * mA }
          : agL
      const yAg = yL + 30 + (anchor + (iA0 + 1.5) * s - 4 - (yL + 30)) * mA
      lead(yAg, tgt.x, tgt.y, 1, 'AGENTS', agentCol, agentCol)
      if (vC > 0.01) {
        const ct = anchor + iC0 * s - 8
        const cbm = anchor + (iC0 + 5) * s + 8
        const cm = (ct + cbm) / 2
        ctx.globalAlpha = vC * 0.6
        ctx.strokeStyle = ink
        ctx.beginPath()
        ctx.moveTo(xB + 6, ct)
        ctx.lineTo(xB, ct)
        ctx.lineTo(xB, cbm)
        ctx.lineTo(xB + 6, cbm)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(x0, cm)
        ctx.lineTo(xB - 6, cm)
        ctx.stroke()
        ctx.globalAlpha = vC
        ctx.strokeStyle = councilCol
        ctx.beginPath()
        ctx.arc(xB, cm, 5, 0, TAU)
        ctx.stroke()
        word('COUNCIL', cm, vC, councilCol)
        ctx.font = '600 10px "JetBrains Mono", ui-monospace, monospace'
        ctx.fillStyle = inkM
        ctx.fillText('SKILLS + AGENTS', x0, cm + 17)
      }
    }
    ctx.globalAlpha = 1
  }

  // ------------------------------------------------------------ listeners

  /** Draws one frame now even when not animating (reduced motion). */
  const redraw = () => {
    if (reduce) {
      if (raf === 0 && !destroyed) raf = win.requestAnimationFrame(frame)
    } else kick()
  }
  const onResize = () => redraw()
  const onVisibility = () => {
    if (doc.hidden) stop()
    else kick()
  }
  const onPointer = (event: Event) => {
    mx = (event as PointerEvent).clientX
    my = (event as PointerEvent).clientY
    if (!reduce) kick()
  }
  const onOut = (event: Event) => {
    if ((event as MouseEvent).relatedTarget) return
    mx = null
    my = null
    if (!reduce) kick()
  }
  const onMotion = () => {
    reduce = !!mq?.matches
    if (reduce) stop()
    redraw()
  }

  win.addEventListener('resize', onResize)
  win.addEventListener('pointermove', onPointer, { passive: true })
  win.addEventListener('pointerdown', onPointer, { passive: true })
  doc.addEventListener('visibilitychange', onVisibility)
  doc.addEventListener('mouseout', onOut)
  mq?.addEventListener('change', onMotion)

  const io = win.IntersectionObserver
    ? new win.IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1]
        if (!entry) return
        visible = entry.isIntersecting
        if (visible) redraw()
        else stop()
      })
    : null
  io?.observe(el.section)

  const ro = win.ResizeObserver ? new win.ResizeObserver(() => redraw()) : null
  ro?.observe(el.section)

  // Canvas text needs the label font loaded; redraw once it is.
  doc.fonts
    ?.load('700 11px "JetBrains Mono"')
    .then(() => {
      if (!destroyed) redraw()
    })
    .catch(() => {})

  redraw()

  return {
    setPalette(next) {
      if (sameColors(next, palette)) return
      palette = next
      sprites = makeSprites(doc, palette)
      redraw()
    },
    setStage(next) {
      if (next === stage) return
      stage = next
      redraw()
    },
    destroy() {
      destroyed = true
      stop()
      win.removeEventListener('resize', onResize)
      win.removeEventListener('pointermove', onPointer)
      win.removeEventListener('pointerdown', onPointer)
      doc.removeEventListener('visibilitychange', onVisibility)
      doc.removeEventListener('mouseout', onOut)
      mq?.removeEventListener('change', onMotion)
      io?.disconnect()
      ro?.disconnect()
    },
    get running() {
      return raf !== 0
    },
  }
}

/** Ink, muted text and the item colors from the active theme. */
export function helixPalette(themeId: ThemeId): HelixPalette {
  const def = themeById(themeId)
  return {
    dark: def.dark,
    ink:
      hexRgb(def.tokens['--lm-text']) ??
      (def.dark ? [246, 241, 231] : [28, 24, 20]),
    inkMuted: def.tokens['--lm-muted'],
    items: def.items,
  }
}

export interface HelixRefs {
  section: RefObject<HTMLElement | null>
  heroText: RefObject<HTMLElement | null>
  heroSlot: RefObject<HTMLElement | null>
  cta: RefObject<HTMLElement | null>
}

/**
 * The canvas behind the hero. Place it inside the hero section, which must
 * be positioned; it fills the section and never takes the pointer.
 */
export default function HelixScene({
  refs,
  stage = 'hover',
}: {
  refs: HelixRefs
  /** Internal: freezes a stage for tests and screenshots. */
  stage?: HelixStage
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { themeId } = useTheme()
  const palette = useMemo(() => helixPalette(themeId), [themeId])
  const controller = useRef<HelixController | null>(null)
  const latest = useRef({ palette, stage })
  latest.current = { palette, stage }

  useEffect(() => {
    const canvas = canvasRef.current
    const section = refs.section.current
    const heroText = refs.heroText.current
    const cta = refs.cta.current
    if (!canvas || !section || !heroText || !cta) return
    const helix = createHelix(
      { canvas, section, heroText, heroSlot: refs.heroSlot.current, cta },
      { win: window, doc: document },
      latest.current,
    )
    controller.current = helix
    return () => {
      helix.destroy()
      controller.current = null
    }
  }, [refs])

  useEffect(() => {
    controller.current?.setPalette(palette)
  }, [palette])

  useEffect(() => {
    controller.current?.setStage(stage)
  }, [stage])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 block size-full"
    />
  )
}
