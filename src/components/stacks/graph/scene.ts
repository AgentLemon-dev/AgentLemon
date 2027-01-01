/**
 * The Stacks graph engine: one canvas, two looks (constellation and map). No graph library. Pan, zoom, pinch, drag a node, drop an item on a
 * category hub to move it there. Light motion runs at 30 frames a second at
 * most and stops when the tab is hidden, the canvas is off screen, or the
 * visitor asked for reduced motion; interaction runs at full rate.
 */
import type { GraphData, GraphItem, GraphKind, GraphVariant } from './types'

export type RGB = readonly [number, number, number]

export interface SceneColors {
  skill: RGB
  agent: RGB
  council: RGB
  text: RGB
  muted: RGB
  ground: RGB
  font: string
  mono: string
}

export interface SceneEvents {
  select: (key: string | null) => void
  move: (key: string, category: string) => void
  hover?: (key: string | null) => void
}

const TINTS: RGB[] = [
  [255, 144, 186],
  [168, 149, 255],
  [85, 219, 202],
  [223, 190, 128],
  [245, 158, 91],
  [111, 207, 134],
  [124, 183, 255],
  [242, 140, 184],
]
const UNSORTED_TINT: RGB = [163, 154, 143]
const AMBIENT_MS = 1000 / 30

type NodeType = 'core' | 'hub' | 'item' | 'ai'

interface Node {
  id: string
  type: NodeType
  x: number
  y: number
  z: number
  vx: number
  vy: number
  tx: number
  ty: number
  tz: number
  color: RGB
  label: string
  item?: GraphItem
  phase: number
  /** Position in the item list, for pair loops. */
  idx: number
  w: number
  h: number
  pinned: boolean
  // Screen position, scale and depth from the last frame.
  sx: number
  sy: number
  ss: number
  depth: number
}

interface Pulse {
  ai: Node
  item: Node
  start: number
}

const rgba = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`
const mix = (a: RGB, b: RGB, t: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * t),
  Math.round(a[1] + (b[1] - a[1]) * t),
  Math.round(a[2] + (b[2] - a[2]) * t),
]
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v))

function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

function hashOf(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function parseColor(value: string): RGB {
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim())
  if (hex) {
    const n = parseInt(hex[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const parts = value.match(/\d+(\.\d+)?/g)
  if (parts && parts.length >= 3)
    return [Number(parts[0]), Number(parts[1]), Number(parts[2])]
  return [200, 200, 200]
}

export class GraphScene {
  private ctx: CanvasRenderingContext2D
  private w = 1
  private h = 1
  private dpr = 1
  private cam = { x: 0, y: 0, k: 1 }
  private camGoal: { x: number; y: number; k: number } | null = null
  private fitK = 1
  private userMoved = false
  private nodes: Node[] = []
  private byId = new Map<string, Node>()
  private hubs: Node[] = []
  private items: Node[] = []
  private ais: Node[] = []
  private core: Node | null = null
  private catColor = new Map<string, RGB>()
  private catCount = new Map<string, number>()
  private alpha = 0
  /** Expected zoom, so label sizes (screen pixels) map to world units. */
  private labelK = 0.8
  private zoneK = 0.8
  private pointers = new Map<number, { x: number; y: number }>()
  private mode: 'none' | 'pan' | 'node' | 'pinch' = 'none'
  private down = { x: 0, y: 0, camX: 0, camY: 0 }
  private moved = false
  private dragNode: Node | null = null
  private grab = { x: 0, y: 0 }
  private pinch = { dist: 1, k: 1, wx: 0, wy: 0 }
  private hoverId: string | null = null
  private selected: string | null = null
  private dropHub: Node | null = null
  private query = ''
  /** The node whose stand-in button has keyboard focus. */
  private keyFocus: string | null = null
  private pulses: Pulse[] = []
  private nextPulse = 0
  private glowCache = new Map<string, HTMLCanvasElement>()
  private backdrop: HTMLCanvasElement | null = null
  private gridCache: { size: number; pattern: CanvasPattern } | null = null
  private raf = 0
  /** Everything but the light motion, redrawn only when something changed. */
  private layer: HTMLCanvasElement | null = null
  private dirty = true
  private timer = 0
  private visible = true
  private observer: IntersectionObserver | null = null
  private resizer: ResizeObserver | null = null
  private reduced: boolean
  private portrait = false
  showAiLinks = true

  constructor(
    private canvas: HTMLCanvasElement,
    private variant: GraphVariant,
    private data: GraphData,
    private colors: SceneColors,
    private events: SceneEvents,
  ) {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('No 2D canvas')
    this.ctx = ctx
    this.reduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    const box = canvas.parentElement?.getBoundingClientRect()
    if (box) {
      this.w = Math.max(1, box.width)
      this.h = Math.max(1, box.height)
      this.portrait = this.h > this.w * 1.1
    }
    this.build()
    this.bind()
    const parent = canvas.parentElement
    if (parent) {
      this.resizer = new ResizeObserver(() => this.resize())
      this.resizer.observe(parent)
      this.observer = new IntersectionObserver(([entry]) => {
        this.visible = entry.isIntersecting
        this.request()
      })
      this.observer.observe(canvas)
    }
    document.addEventListener('visibilitychange', this.onVisibility)
    this.resize()
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    clearTimeout(this.timer)
    this.resizer?.disconnect()
    this.observer?.disconnect()
    document.removeEventListener('visibilitychange', this.onVisibility)
    const c = this.canvas
    c.removeEventListener('pointerdown', this.onDown)
    c.removeEventListener('pointermove', this.onMove)
    c.removeEventListener('pointerup', this.onUp)
    c.removeEventListener('pointercancel', this.onUp)
    c.removeEventListener('pointerleave', this.onLeave)
    c.removeEventListener('wheel', this.onWheel)
  }

  // ---------- Public controls ----------

  setData(data: GraphData) {
    if (data === this.data) return
    const old = new Map(this.nodes.map((n) => [n.id, n]))
    this.data = data
    this.build(old)
    this.request()
  }

  setQuery(query: string) {
    this.query = query.trim().toLowerCase()
    if (this.query) {
      const hit = this.items.find((n) =>
        n.item!.name.toLowerCase().includes(this.query),
      )
      if (hit) this.focusNode(hit, false)
    }
    this.request()
  }

  select(key: string | null) {
    this.selected = key
    this.request()
  }

  zoomBy(factor: number) {
    const k = clamp(this.cam.k * factor, this.fitK * 0.45, 4)
    this.camGoal = { x: this.cam.x, y: this.cam.y, k }
    this.userMoved = true
    this.touch()
  }

  fit() {
    this.userMoved = false
    this.camGoal = this.fitCamera()
    this.touch()
  }

  setOption(name: 'showAiLinks', on: boolean) {
    this[name] = on
    this.touch()
  }

  /** Keyboard focus moved to a node's button: ring it and bring it into view. */
  highlight(id: string | null) {
    this.keyFocus = id
    const node = id ? this.byId.get(id) : undefined
    if (node) this.focusNode(node, false)
    this.request()
  }

  /** Fly in to a category, as a click on its hub does. */
  zoomTo(id: string) {
    const node = this.byId.get(id)
    if (node) this.focusNode(node)
  }

  /** Screen position of a node by label, for previews and tests. */
  where(label: string) {
    const node = this.nodes.find((n) => n.label === label)
    return node ? { x: node.sx, y: node.sy } : null
  }

  // ---------- Layout ----------

  private build(old?: Map<string, Node>) {
    const { categories, items, ais } = this.data
    this.catColor.clear()
    this.catCount.clear()
    let tint = 0
    for (const category of categories) {
      this.catColor.set(
        category.id,
        category.id === 'unsorted'
          ? UNSORTED_TINT
          : TINTS[tint++ % TINTS.length],
      )
      this.catCount.set(category.id, 0)
    }
    for (const item of items)
      this.catCount.set(
        item.category,
        (this.catCount.get(item.category) ?? 0) + 1,
      )

    const make = (
      id: string,
      type: NodeType,
      label: string,
      color: RGB,
    ): Node => {
      const prev = old?.get(id)
      const node: Node = {
        id,
        type,
        x: prev?.x ?? 0,
        y: prev?.y ?? 0,
        z: prev?.z ?? 0,
        vx: 0,
        vy: 0,
        tx: 0,
        ty: 0,
        tz: 0,
        color,
        label,
        phase: (hashOf(id) % 1000) / 159,
        idx: 0,
        w: 0,
        h: 0,
        pinned: false,
        sx: 0,
        sy: 0,
        ss: 1,
        depth: 1,
      }
      return node
    }

    this.core = make('core', 'core', 'My Workspace', this.colors.skill)
    this.hubs = categories.map((c) =>
      make(`hub:${c.id}`, 'hub', c.name, this.catColor.get(c.id)!),
    )
    this.items = items.map((item) => {
      const node = make(
        item.key,
        'item',
        item.name,
        this.colors[item.kind as GraphKind],
      )
      node.item = item
      return node
    })
    this.items.forEach((node, index) => (node.idx = index))
    this.ais = ais.map((ai) =>
      make(`ai:${ai.id}`, 'ai', ai.name, parseColor(ai.color)),
    )
    this.nodes = [this.core, ...this.hubs, ...this.items, ...this.ais]
    this.byId = new Map(this.nodes.map((n) => [n.id, n]))

    if (this.variant === 'constellation') this.layoutConstellation(!!old)
    else this.layoutMap(!!old)
  }

  private hubOf(node: Node) {
    return this.byId.get(`hub:${node.item!.category}`)!
  }

  private layoutConstellation(keep: boolean) {
    const n = this.hubs.length
    const rand = seeded(11)
    const R = 260 + 24 * n
    this.hubs.forEach((hub, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
      hub.tx = Math.cos(a) * R * (this.portrait ? 0.8 : 1.3)
      hub.ty = Math.sin(a) * R * (this.portrait ? 1.45 : 0.86)
      if (!keep || (hub.x === 0 && hub.y === 0)) {
        hub.x = hub.tx
        hub.y = hub.ty
      }
    })
    this.ais.forEach((ai, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / this.ais.length
      ai.x = ai.tx = Math.cos(a) * 62
      ai.y = ai.ty = Math.sin(a) * 62
    })
    for (const item of this.items) item.w = this.measure(item.label, 12) + 12
    for (const item of this.items) {
      const hub = this.hubOf(item)
      if (keep && (item.x !== 0 || item.y !== 0)) continue
      const a = rand() * Math.PI * 2
      const r = 30 + rand() * 70
      item.x = hub.x + Math.cos(a) * r
      item.y = hub.y + Math.sin(a) * r
    }
    this.alpha = 1
    if (!keep) {
      for (let i = 0; i < 160; i++) this.tickConstellation()
      const k = this.fitCamera().k
      this.labelK = k >= 0.5 ? k : 0.9
      this.zoneK = k
      this.alpha = 1
      for (let i = 0; i < 420; i++) this.tickConstellation()
    }
    this.alpha = keep ? 0.6 : 0
  }

  private tickConstellation() {
    const a = this.alpha
    const push = (p: Node, q: Node, reach: number, strength: number) => {
      const dx = q.x - p.x
      const dy = q.y - p.y
      const d2 = dx * dx + dy * dy || 1
      if (d2 > reach * reach) return
      const d = Math.sqrt(d2)
      const f = ((reach - d) / reach) * strength * a
      const ux = dx / d
      const uy = dy / d
      if (!p.pinned) {
        p.vx -= ux * f
        p.vy -= uy * f
      }
      if (!q.pinned) {
        q.vx += ux * f
        q.vy += uy * f
      }
    }
    for (const hub of this.hubs) {
      hub.vx += (hub.tx - hub.x) * 0.03 * a
      hub.vy += (hub.ty - hub.y) * 0.03 * a
    }
    for (let i = 0; i < this.hubs.length; i++)
      for (let j = i + 1; j < this.hubs.length; j++)
        push(this.hubs[i], this.hubs[j], 380, 1.2)
    for (const item of this.items) {
      const hub = this.hubOf(item)
      const count = this.catCount.get(item.item!.category) ?? 1
      const rest = 52 + 13 * Math.sqrt(count)
      const dx = hub.x - item.x
      const dy = hub.y - item.y
      const d = Math.hypot(dx, dy) || 1
      const f = ((d - rest) / d) * 0.05 * a
      item.vx += dx * f
      item.vy += dy * f
      for (const other of this.hubs) push(other, item, 90, 2.4)
    }

    // Item pairs, found through a grid so 600 items stay cheap.
    const lk = this.labelK
    const gap = 20 / lk
    const boxOf = (n: Node) => {
      const side = n.x < this.hubOf(n).x ? -1 : 1
      const w = (n.w + 10) / lk
      return side < 0 ? [n.x - w, n.x + 6 / lk] : [n.x - 6 / lk, n.x + w]
    }
    const C = 160
    const cellKey = (cx: number, cy: number) =>
      (cx + 32768) * 65536 + (cy + 32768)
    const grid = new Map<number, Node[]>()
    for (const n of this.items) {
      const key = cellKey(Math.floor(n.x / C), Math.floor(n.y / C))
      const cell = grid.get(key)
      if (cell) cell.push(n)
      else grid.set(key, [n])
    }
    for (const p of this.items) {
      const cx = Math.floor(p.x / C)
      const cy = Math.floor(p.y / C)
      const bp = boxOf(p)
      for (let gx = cx - 2; gx <= cx + 2; gx++)
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          const cell = grid.get(cellKey(gx, gy))
          if (!cell) continue
          for (const q of cell) {
            if (q.idx <= p.idx) continue
            const same = p.item!.category === q.item!.category
            push(p, q, 70, same ? 1.6 : 2.4)
            // Labels that would overlap slide apart vertically.
            const dy = q.y - p.y
            if (Math.abs(dy) >= gap) continue
            const bq = boxOf(q)
            if (bp[1] < bq[0] || bq[1] < bp[0]) continue
            const f = (gap - Math.abs(dy)) * 0.35 * a
            const dir = dy === 0 ? (p.idx % 2 ? 1 : -1) : Math.sign(dy)
            if (!p.pinned) p.vy -= dir * f
            if (!q.pinned) q.vy += dir * f
          }
        }
      // Keep clear of every hub's own name and count.
      const zk = this.zoneK
      const half = Math.min(56 / zk, 130)
      const px = lk === zk ? bp : [p.x - 8 / zk, p.x + 8 / zk]
      for (const hub of this.hubs) {
        const zx = hub.x
        const zy = hub.y + (Math.max(15, 24 * zk) + 22) / zk
        if (Math.abs(p.y - zy) > 24 / zk) continue
        if (px[1] < zx - half || px[0] > zx + half) continue
        const dx = p.x - zx || 1
        const ddy = p.y - zy || 1
        const d = Math.hypot(dx, ddy)
        if (!p.pinned) {
          p.vx += (dx / d) * 5 * a
          p.vy += (ddy / d) * 5 * a
        }
      }
    }
    for (const node of [...this.hubs, ...this.items]) {
      if (node.pinned) {
        node.vx = node.vy = 0
        continue
      }
      node.vx *= 0.6
      node.vy *= 0.6
      node.x += node.vx
      node.y += node.vy
    }
    this.alpha *= 0.985
  }

  private measure(text: string, size: number, weight = 500) {
    this.ctx.font = `${weight} ${size}px ${this.colors.font}`
    return this.ctx.measureText(text).width
  }

  private layoutMap(keep: boolean) {
    const ROW = 36
    const core = this.core!
    core.w = 210
    core.h = 78
    const itemsOf = (hub: Node) =>
      this.items.filter((it) => `hub:${it.item!.category}` === hub.id)
    for (const it of this.items) {
      it.h = 30
      it.w =
        Math.ceil(this.measure(it.label, 13)) + 40 + it.item!.ais.length * 10
    }
    if (this.portrait) {
      // Phone: one column of categories, items to the right, read top down.
      core.tx = 0
      core.ty = 0
      let y = core.h / 2 + 70
      for (const hub of this.hubs) {
        hub.w = 128
        hub.h = 64
        hub.tx = -120
        const mine = itemsOf(hub)
        const block = Math.max(hub.h, mine.length * ROW)
        hub.ty = y + block / 2 - ROW / 2 + (mine.length ? 0 : ROW / 2)
        mine.forEach((it, j) => {
          it.tx = -120 + 64 + 36 + it.w / 2
          it.ty = y + j * ROW
        })
        hub.ty = mine.length ? y + ((mine.length - 1) * ROW) / 2 : y
        y += block + 34
      }
    } else {
      core.tx = core.ty = 0
      // Two sides, balanced by item count, order kept within a side.
      const sides: Node[][] = [[], []]
      const load = [0, 0]
      const total = this.items.length
      for (const hub of this.hubs) {
        const n = itemsOf(hub).length
        const side = load[0] + n / 2 <= total / 2 || load[1] > load[0] ? 0 : 1
        sides[side].push(hub)
        load[side] += Math.max(n, 2)
      }
      sides.forEach((list, side) => {
        const dir = side === 0 ? -1 : 1
        const blocks = list.map((hub) =>
          Math.max(90, itemsOf(hub).length * ROW + 20),
        )
        const height =
          blocks.reduce((a, b) => a + b, 0) + (list.length - 1) * 24
        let y = -height / 2
        list.forEach((hub, i) => {
          hub.w = 190
          hub.h = 70
          hub.tx = dir * 320
          hub.ty = y + blocks[i] / 2
          const mine = itemsOf(hub)
          mine.forEach((it, j) => {
            const edge = dir * (320 + 95 + 110)
            it.tx = edge + (dir * it.w) / 2
            it.ty = hub.ty + (j - (mine.length - 1) / 2) * ROW
          })
          y += blocks[i] + 24
        })
      })
    }
    for (const node of this.nodes) {
      if (node.type === 'ai') continue
      if (!keep || (node.x === 0 && node.y === 0 && node !== core)) {
        node.x = node.tx
        node.y = node.ty
      }
    }
  }

  // ---------- Camera ----------

  private resize() {
    const parent = this.canvas.parentElement
    if (!parent) return
    const rect = parent.getBoundingClientRect()
    this.w = Math.max(1, rect.width)
    this.h = Math.max(1, rect.height)
    this.dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.width = Math.round(this.w * this.dpr)
    this.canvas.height = Math.round(this.h * this.dpr)
    this.canvas.style.width = `${this.w}px`
    this.canvas.style.height = `${this.h}px`
    this.backdrop = null
    if (this.variant === 'map') this.layoutMap(true)
    const goal = this.fitCamera()
    if (!this.userMoved) Object.assign(this.cam, goal)
    this.fitK = goal.k
    this.request()
  }

  private bounds() {
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    const add = (x: number, y: number, mx: number, my: number) => {
      x0 = Math.min(x0, x - mx)
      x1 = Math.max(x1, x + mx)
      y0 = Math.min(y0, y - my)
      y1 = Math.max(y1, y + my)
    }
    if (this.variant === 'map') {
      for (const n of this.nodes)
        if (n.type !== 'ai') add(n.tx, n.ty, n.w / 2 + 12, n.h / 2 + 12)
      if (this.portrait && this.hubs[0]) add(this.hubs[0].tx - 90, 0, 0, 0)
    } else {
      for (const n of this.nodes) {
        const label = n.type === 'item' ? 110 : 60
        add(n.x, n.y, label, 40)
      }
    }
    return { x0, y0, x1, y1 }
  }

  private fitCamera() {
    const b = this.bounds()
    const phone = this.w < 640
    const padX = phone ? 12 : 48
    const padTop = phone ? (this.variant === 'map' ? 96 : 64) : 72
    const padBottom = phone ? 64 : 72
    const k = Math.min(
      (this.w - padX * 2) / (b.x1 - b.x0),
      (this.h - padTop - padBottom) / (b.y1 - b.y0),
    )
    if (this.variant === 'map' && k < 0.8) {
      // Readable first: start at a size where the words read, then pan.
      const kk = this.portrait ? 0.82 : 0.8
      // Top-anchored so reading starts at the first category, not mid-list.
      return {
        x: this.portrait ? (b.x0 + b.x1) / 2 : 0,
        y: b.y0 - padTop / kk + this.h / 2 / kk,
        k: kk,
      }
    }
    return {
      x: (b.x0 + b.x1) / 2,
      y: (b.y0 + b.y1) / 2 - (padTop - padBottom) / 2 / k,
      k: clamp(k, 0.12, 2.2),
    }
  }

  private toScreen(x: number, y: number) {
    return {
      x: (x - this.cam.x) * this.cam.k + this.w / 2,
      y: (y - this.cam.y) * this.cam.k + this.h / 2,
    }
  }

  private toWorld(x: number, y: number) {
    return {
      x: (x - this.w / 2) / this.cam.k + this.cam.x,
      y: (y - this.h / 2) / this.cam.k + this.cam.y,
    }
  }

  private focusNode(node: Node, zoom = true) {
    let x = node.x
    const y = node.y
    if (this.variant === 'map' && node.type === 'hub' && !this.portrait) {
      // Bring the category's list of items into view with it.
      x = node.x + (Math.sign(node.x) || 1) * 230
    }
    this.camGoal = {
      x,
      y,
      k: zoom ? clamp(Math.max(this.fitK * 2, 1.15), 0.5, 2.6) : this.cam.k,
    }
    this.userMoved = true
    this.touch()
  }

  // ---------- Input ----------

  private bind() {
    const c = this.canvas
    c.style.touchAction = 'none'
    c.addEventListener('pointerdown', this.onDown)
    c.addEventListener('pointermove', this.onMove)
    c.addEventListener('pointerup', this.onUp)
    c.addEventListener('pointercancel', this.onUp)
    c.addEventListener('pointerleave', this.onLeave)
    c.addEventListener('wheel', this.onWheel, { passive: false })
  }

  private local(event: PointerEvent | WheelEvent) {
    const rect = this.canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  private touch() {
    this.request()
  }

  private onVisibility = () => this.request()

  private onDown = (event: PointerEvent) => {
    const p = this.local(event)
    this.canvas.setPointerCapture(event.pointerId)
    this.pointers.set(event.pointerId, p)
    this.camGoal = null
    this.touch()
    if (this.pointers.size === 2) {
      this.releaseNode()
      const [a, b] = [...this.pointers.values()]
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const world = this.toWorld(mid.x, mid.y)
      this.pinch = {
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        k: this.cam.k,
        wx: world.x,
        wy: world.y,
      }
      this.mode = 'pinch'
      this.moved = true
      return
    }
    if (this.pointers.size > 2) return
    this.moved = false
    this.down = {
      x: p.x,
      y: p.y,
      camX: this.cam.x,
      camY: this.cam.y,
    }
    const hit = this.hitTest(p.x, p.y)
    const draggable = hit && (hit.type === 'item' || hit.type === 'hub')
    if (draggable) {
      this.mode = 'node'
      this.dragNode = hit
      const world = this.toWorld(p.x, p.y)
      this.grab = { x: hit.x - world.x, y: hit.y - world.y }
    } else {
      this.mode = 'pan'
    }
    this.canvas.style.cursor = 'grabbing'
  }

  private onMove = (event: PointerEvent) => {
    const p = this.local(event)
    if (!this.pointers.has(event.pointerId)) {
      const hit = this.hitTest(p.x, p.y)
      const id = hit?.id ?? null
      if (id !== this.hoverId) {
        this.hoverId = id
        this.events.hover?.(hit?.type === 'item' ? hit.id : null)
        this.canvas.style.cursor = hit
          ? hit.type === 'item' || hit.type === 'hub'
            ? 'pointer'
            : 'default'
          : 'grab'
        this.request()
      }
      return
    }
    this.pointers.set(event.pointerId, p)
    this.touch()
    if (this.mode === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const k = clamp(
        (this.pinch.k * dist) / this.pinch.dist,
        this.fitK * 0.45,
        4,
      )
      this.cam.k = k
      this.cam.x = this.pinch.wx - (mid.x - this.w / 2) / k
      this.cam.y = this.pinch.wy - (mid.y - this.h / 2) / k
      this.userMoved = true
      return
    }
    const dx = p.x - this.down.x
    const dy = p.y - this.down.y
    if (!this.moved && Math.hypot(dx, dy) < 5) return
    this.moved = true
    if (this.mode === 'pan') {
      this.cam.x = this.down.camX - dx / this.cam.k
      this.cam.y = this.down.camY - dy / this.cam.k
      this.userMoved = true
    } else if (this.mode === 'node' && this.dragNode) {
      const node = this.dragNode
      node.pinned = true
      const world = this.toWorld(p.x, p.y)
      node.x = world.x + this.grab.x
      node.y = world.y + this.grab.y
      if (this.variant === 'constellation')
        this.alpha = Math.max(this.alpha, 0.35)
      if (node.type === 'hub' && this.variant === 'map') {
        // A hub drags its items along.
        const ddx = node.x - node.tx
        const ddy = node.y - node.ty
        for (const it of this.items)
          if (this.hubOf(it) === node) {
            it.x = it.tx + ddx
            it.y = it.ty + ddy
          }
      }
      this.dropHub = node.type === 'item' ? this.findDropHub(node, p) : null
    }
  }

  private onUp = (event: PointerEvent) => {
    const p = this.local(event)
    this.pointers.delete(event.pointerId)
    if (this.canvas.hasPointerCapture(event.pointerId))
      this.canvas.releasePointerCapture(event.pointerId)
    if (this.mode === 'pinch') {
      if (this.pointers.size === 0) this.mode = 'none'
      return
    }
    const node = this.dragNode
    if (!this.moved) {
      const hit = this.hitTest(p.x, p.y)
      if (hit?.type === 'item') {
        this.selected = hit.id
        this.events.select(hit.id)
      } else if (hit?.type === 'hub') {
        this.focusNode(hit)
      } else if (!hit) {
        this.selected = null
        this.events.select(null)
      }
    } else if (node && node.type === 'item') {
      const target = this.dropHub
      if (target && target.id !== `hub:${node.item!.category}`) {
        this.events.move(node.item!.key, target.id.slice(4))
      } else if (this.variant === 'map') {
        // Not dropped on a hub: settle back into its list.
        node.pinned = false
      }
    } else if (node && node.type === 'hub' && this.variant === 'map') {
      node.tx = node.x
      node.ty = node.y
      for (const it of this.items)
        if (this.hubOf(it) === node) {
          it.tx = it.x
          it.ty = it.y
        }
    }
    this.releaseNode()
    this.mode = 'none'
    this.canvas.style.cursor = 'grab'
    this.touch()
  }

  private releaseNode() {
    if (this.dragNode) this.dragNode.pinned = false
    if (this.dragNode && this.variant === 'constellation') this.alpha = 0.3
    this.dragNode = null
    this.dropHub = null
  }

  private onLeave = () => {
    if (this.pointers.size) return
    this.hoverId = null
    this.events.hover?.(null)
    this.request()
  }

  private onWheel = (event: WheelEvent) => {
    event.preventDefault()
    const p = this.local(event)
    const before = this.toWorld(p.x, p.y)
    const k = clamp(
      this.cam.k * Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0016)),
      this.fitK * 0.45,
      4,
    )
    this.cam.k = k
    this.cam.x = before.x - (p.x - this.w / 2) / k
    this.cam.y = before.y - (p.y - this.h / 2) / k
    this.camGoal = null
    this.userMoved = true
    this.touch()
  }

  private hitTest(x: number, y: number): Node | null {
    const k = this.cam.k
    if (this.variant === 'map') {
      const world = this.toWorld(x, y)
      for (let i = this.nodes.length - 1; i >= 0; i--) {
        const n = this.nodes[i]
        if (n.type === 'ai' || !n.w) continue
        if (
          Math.abs(world.x - n.x) <= n.w / 2 &&
          Math.abs(world.y - n.y) <= n.h / 2
        )
          return n
      }
      return null
    }
    let best: Node | null = null
    let bestD = Infinity
    for (const n of this.nodes) {
      if (n.type === 'core' && this.variant === 'constellation') continue
      const r =
        n.type === 'hub'
          ? Math.max(26, 30 * k * n.ss)
          : n.type === 'ai'
            ? Math.max(14, 18 * k)
            : Math.max(13, 10 * k * n.ss)
      const d = Math.hypot(n.sx - x, n.sy - y)
      if (d <= r && d < bestD) {
        best = n
        bestD = d
      }
      // Item labels are part of the target.
      if (n.type === 'item' && n.depth > 0.4 && !best && this.labelBox(n)) {
        const box = this.labelBox(n)!
        if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) best = n
      }
    }
    return best
  }

  private labelBox(n: Node) {
    const side = (n as Node & { side?: number }).side
    if (side === undefined) return null
    const w = this.measure(n.label, 12)
    const x0 = side < 0 ? n.sx - 10 - w : n.sx + 10
    return { x0, x1: x0 + w, y0: n.sy - 9, y1: n.sy + 7 }
  }

  private findDropHub(node: Node, screen: { x: number; y: number }) {
    let best: Node | null = null
    let bestD = Infinity
    for (const hub of this.hubs) {
      let d: number
      if (this.variant === 'map') {
        const world = this.toWorld(screen.x, screen.y)
        const inside =
          Math.abs(world.x - hub.x) <= hub.w / 2 + 18 &&
          Math.abs(world.y - hub.y) <= hub.h / 2 + 18
        d = inside ? 0 : Infinity
      } else {
        d = Math.hypot(hub.x - node.x, hub.y - node.y) * this.cam.k
        if (d > Math.max(48, 60 * this.cam.k)) d = Infinity
      }
      if (d < bestD) {
        best = hub
        bestD = d
      }
    }
    return best
  }

  // ---------- Frame loop ----------

  private ambientOn() {
    return (
      !this.reduced && this.visible && document.visibilityState === 'visible'
    )
  }

  private request() {
    this.dirty = true
    this.schedule()
  }

  private schedule() {
    if (this.raf) return
    clearTimeout(this.timer)
    this.timer = 0
    this.raf = requestAnimationFrame(this.frame)
  }

  private frame = (now: number) => {
    this.raf = 0
    let busy = this.pointers.size > 0

    if (this.variant === 'constellation' && this.alpha > 0.01) {
      this.tickConstellation()
      busy = true
    }
    if (this.variant !== 'constellation') busy = this.lerpNodes() || busy
    if (this.camGoal) {
      const g = this.camGoal
      const t = this.reduced ? 1 : 0.16
      this.cam.x += (g.x - this.cam.x) * t
      this.cam.y += (g.y - this.cam.y) * t
      this.cam.k += (g.k - this.cam.k) * t
      if (
        Math.abs(g.k - this.cam.k) < 0.002 &&
        Math.abs(g.x - this.cam.x) * this.cam.k < 0.5 &&
        Math.abs(g.y - this.cam.y) * this.cam.k < 0.5
      ) {
        Object.assign(this.cam, g)
        this.camGoal = null
      }
      busy = true
    }
    {
      // Static picture into its own layer, then only the light motion on top.
      if (busy || this.dirty || !this.layer) {
        const layer = this.layer ?? document.createElement('canvas')
        if (
          layer.width !== this.canvas.width ||
          layer.height !== this.canvas.height
        ) {
          layer.width = this.canvas.width
          layer.height = this.canvas.height
        }
        this.layer = layer
        const main = this.ctx
        this.ctx = layer.getContext('2d')!
        this.draw(now)
        this.ctx = main
      }
      const ctx = this.ctx
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalCompositeOperation = 'copy'
      ctx.drawImage(this.layer, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
      if (this.ambientOn()) {
        if (this.variant === 'constellation')
          this.overlayConstellation(now / 1000)
        else this.overlayMap(now / 1000)
      }
    }
    this.dirty = false

    if (busy) this.request()
    else if (this.ambientOn()) {
      this.timer = window.setTimeout(() => {
        this.timer = 0
        this.schedule()
      }, AMBIENT_MS)
    }
  }

  private lerpNodes() {
    let busy = false
    for (const n of this.nodes) {
      if (n.pinned || n.type === 'ai') continue
      const dx = n.tx - n.x
      const dy = n.ty - n.y
      const dz = n.tz - n.z
      if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) < 0.3) {
        n.x = n.tx
        n.y = n.ty
        n.z = n.tz
        continue
      }
      const t = this.reduced ? 1 : 0.14
      n.x += dx * t
      n.y += dy * t
      n.z += dz * t
      busy = true
    }
    return busy
  }

  // ---------- Drawing ----------

  private glow(color: RGB) {
    const key = color.join(',')
    let sprite = this.glowCache.get(key)
    if (!sprite) {
      sprite = document.createElement('canvas')
      sprite.width = sprite.height = 128
      const g = sprite.getContext('2d')!
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
      grad.addColorStop(0, rgba(color, 0.9))
      grad.addColorStop(0.16, rgba(color, 0.42))
      grad.addColorStop(0.45, rgba(color, 0.1))
      grad.addColorStop(1, rgba(color, 0))
      g.fillStyle = grad
      g.fillRect(0, 0, 128, 128)
      this.glowCache.set(key, sprite)
    }
    return sprite
  }

  private drawGlow(x: number, y: number, r: number, color: RGB, alpha: number) {
    if (r < 1 || alpha <= 0) return
    const ctx = this.ctx
    ctx.globalAlpha = alpha
    ctx.drawImage(this.glow(color), x - r, y - r, r * 2, r * 2)
    ctx.globalAlpha = 1
  }

  private makeBackdrop() {
    const c = document.createElement('canvas')
    const pad = 80
    c.width = Math.round((this.w + pad * 2) * this.dpr)
    c.height = Math.round((this.h + pad * 2) * this.dpr)
    const g = c.getContext('2d')!
    g.scale(this.dpr, this.dpr)
    const W = this.w + pad * 2
    const H = this.h + pad * 2
    const ground = this.colors.ground
    g.fillStyle = rgba(ground, 1)
    g.fillRect(0, 0, W, H)
    const tintA = this.colors.agent
    const tintB = this.colors.skill
    const blob = (x: number, y: number, r: number, c2: RGB, a: number) => {
      const grad = g.createRadialGradient(x, y, 0, x, y, r)
      grad.addColorStop(0, rgba(c2, a))
      grad.addColorStop(1, rgba(c2, 0))
      g.fillStyle = grad
      g.fillRect(0, 0, W, H)
    }
    if (this.variant !== 'map') {
      blob(W * 0.22, H * 0.2, Math.max(W, H) * 0.55, tintA, 0.11)
      blob(W * 0.85, H * 0.9, Math.max(W, H) * 0.5, tintB, 0.05)
      const rand = seeded(3)
      const count = Math.round((W * H) / 5200)
      for (let i = 0; i < count; i++) {
        const a = 0.08 + rand() * 0.32
        g.fillStyle = rgba(this.colors.text, a)
        const s = rand() < 0.08 ? 1.6 : 0.9
        g.fillRect(rand() * W, rand() * H, s, s)
      }
    } else {
      blob(W * 0.5, H * 0.45, Math.max(W, H) * 0.6, tintA, 0.08)
    }
    // Vignette.
    const v = g.createRadialGradient(
      W / 2,
      H / 2,
      Math.min(W, H) * 0.35,
      W / 2,
      H / 2,
      Math.max(W, H) * 0.75,
    )
    v.addColorStop(0, 'rgba(0,0,0,0)')
    v.addColorStop(1, 'rgba(0,0,0,0.45)')
    g.fillStyle = v
    g.fillRect(0, 0, W, H)
    this.backdrop = c
  }

  private drawBackdrop() {
    if (!this.backdrop) this.makeBackdrop()
    const ctx = this.ctx
    const pad = 80
    const ox = clamp(-this.cam.x * this.cam.k * 0.06, -pad, pad)
    const oy = clamp(-this.cam.y * this.cam.k * 0.06, -pad, pad)
    ctx.drawImage(
      this.backdrop!,
      -pad + ox,
      -pad + oy,
      this.w + pad * 2,
      this.h + pad * 2,
    )
    if (this.variant === 'map') this.drawGrid()
  }

  private drawGrid() {
    const ctx = this.ctx
    let size = 28 * this.cam.k
    while (size < 14) size *= 2
    const rounded = Math.round(size * this.dpr) / this.dpr
    if (!this.gridCache || this.gridCache.size !== rounded) {
      const c = document.createElement('canvas')
      const px = Math.max(2, Math.round(rounded * this.dpr))
      c.width = c.height = px
      const g = c.getContext('2d')!
      g.fillStyle = rgba(this.colors.text, 0.13)
      const dot = Math.max(1, this.dpr * 1.1)
      g.fillRect(0, 0, dot, dot)
      this.gridCache = {
        size: rounded,
        pattern: ctx.createPattern(c, 'repeat')!,
      }
    }
    const origin = this.toScreen(0, 0)
    const m = new DOMMatrix()
      .scale(1 / this.dpr, 1 / this.dpr)
      .translate(
        ((origin.x % rounded) + rounded) * this.dpr,
        ((origin.y % rounded) + rounded) * this.dpr,
      )
    this.gridCache.pattern.setTransform(m)
    ctx.fillStyle = this.gridCache.pattern
    ctx.fillRect(0, 0, this.w, this.h)
  }

  private shape(kind: GraphKind, x: number, y: number, r: number) {
    const ctx = this.ctx
    ctx.beginPath()
    if (kind === 'skill') {
      ctx.arc(x, y, r, 0, Math.PI * 2)
    } else if (kind === 'agent') {
      const s = r * 1.3
      ctx.moveTo(x, y - s)
      ctx.lineTo(x + s, y)
      ctx.lineTo(x, y + s)
      ctx.lineTo(x - s, y)
      ctx.closePath()
    } else {
      const s = r * 1.18
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i
        const px = x + Math.cos(a) * s
        const py = y + Math.sin(a) * s
        if (i) ctx.lineTo(px, py)
        else ctx.moveTo(px, py)
      }
      ctx.closePath()
    }
  }

  private text(
    value: string,
    x: number,
    y: number,
    opts: {
      size?: number
      weight?: number
      color: string
      align?: CanvasTextAlign
      mono?: boolean
      halo?: boolean
      maxWidth?: number
    },
  ) {
    const ctx = this.ctx
    ctx.font = `${opts.weight ?? 500} ${opts.size ?? 12}px ${opts.mono ? this.colors.mono : this.colors.font}`
    ctx.textAlign = opts.align ?? 'left'
    ctx.textBaseline = 'middle'
    let shown = value
    if (opts.maxWidth && ctx.measureText(value).width > opts.maxWidth) {
      while (
        shown.length > 1 &&
        ctx.measureText(`${shown}…`).width > opts.maxWidth
      )
        shown = shown.slice(0, -1)
      shown = `${shown}…`
    }
    if (opts.halo) {
      ctx.lineJoin = 'round'
      ctx.lineWidth = 3.5
      ctx.strokeStyle = rgba(this.colors.ground, 0.92)
      ctx.strokeText(shown, x, y)
    }
    ctx.fillStyle = opts.color
    ctx.fillText(shown, x, y)
  }

  private aiFilter = '*'

  setAiFilter(value: string) {
    this.aiFilter = value
    this.request()
  }

  private matches(n: Node) {
    const item = n.item!
    const matchesAi =
      this.aiFilter === '*' ||
      (this.aiFilter === ''
        ? !item.ais.length
        : item.ais.includes(this.aiFilter))
    return (
      matchesAi && (!this.query || item.name.toLowerCase().includes(this.query))
    )
  }

  private related(n: Node) {
    const focus =
      this.dragNode?.id ?? this.hoverId ?? this.keyFocus ?? this.selected
    if (!focus) return null
    const f = this.byId.get(focus)
    if (!f) return null
    if (f.id === n.id) return true
    if (f.type === 'ai' && n.item) return n.item.ais.includes(f.id.slice(3))
    if (f.type === 'hub' && n.item) return `hub:${n.item.category}` === f.id
    return false
  }

  private draw(now: number) {
    const ctx = this.ctx
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    this.drawBackdrop()
    const t = now / 1000
    if (this.variant === 'constellation') this.drawConstellation(t)
    else this.drawMap()
  }

  private drawConstellation(t: number) {
    const ctx = this.ctx
    const k = this.cam.k
    const focus =
      this.dragNode?.id ?? this.hoverId ?? this.keyFocus ?? this.selected
    const focusNode = focus ? this.byId.get(focus) : undefined

    for (const n of this.nodes) {
      const s = this.toScreen(n.x, n.y)
      const drift = false
      n.sx = s.x + (drift ? Math.sin(t * 0.7 + n.phase) * 1.8 : 0)
      n.sy = s.y + (drift ? Math.cos(t * 0.55 + n.phase * 1.3) * 1.8 : 0)
      n.ss = 1
      n.depth = 1
    }

    // AI links: the web through the middle.
    ctx.lineWidth = 1
    if (this.showAiLinks) {
      for (const item of this.items) {
        for (const id of item.item!.ais) {
          const ai = this.byId.get(`ai:${id}`)
          if (!ai) continue
          const hot =
            focusNode &&
            (focusNode === item ||
              focusNode === ai ||
              (focusNode.type === 'hub' && this.hubOf(item) === focusNode))
          const dim = !this.matches(item)
          ctx.strokeStyle = rgba(
            ai.color,
            dim ? 0.02 : hot ? 0.55 : focusNode ? 0.04 : 0.09,
          )
          ctx.beginPath()
          ctx.moveTo(ai.sx, ai.sy)
          const mx = (ai.sx + item.sx) / 2
          const my = (ai.sy + item.sy) / 2
          ctx.quadraticCurveTo(
            mx * 0.92 + this.w * 0.04,
            my * 0.92 + this.h * 0.04,
            item.sx,
            item.sy,
          )
          ctx.stroke()
        }
      }
    }

    // Hub spokes.
    for (const item of this.items) {
      const hub = this.hubOf(item)
      const rel = this.related(item)
      const dim = !this.matches(item)
      ctx.strokeStyle = rgba(hub.color, dim ? 0.05 : rel ? 0.75 : 0.26)
      ctx.lineWidth = rel ? 1.4 : 1
      ctx.beginPath()
      ctx.moveTo(hub.sx, hub.sy)
      ctx.lineTo(item.sx, item.sy)
      ctx.stroke()
    }

    // Glows.
    ctx.globalCompositeOperation = 'lighter'
    for (const hub of this.hubs) {
      const pulse = 1
      this.drawGlow(hub.sx, hub.sy, 110 * k * pulse, hub.color, 0.55)
    }
    for (const item of this.items) {
      const dim = !this.matches(item)
      this.drawGlow(
        item.sx,
        item.sy,
        20 * Math.max(k, 0.5),
        item.color,
        dim ? 0.08 : 0.5,
      )
    }
    for (const ai of this.ais)
      this.drawGlow(ai.sx, ai.sy, 46 * k, ai.color, 0.35)

    ctx.globalCompositeOperation = 'source-over'

    // Drop target ring.
    if (this.dropHub) {
      const hub = this.dropHub
      ctx.setLineDash([5, 5])
      ctx.strokeStyle = rgba(this.colors.skill, 0.95)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(hub.sx, hub.sy, Math.max(34, 46 * k), 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }

    // Hubs.
    for (const hub of this.hubs) {
      const r = Math.max(15, 24 * k)
      const rel = focusNode === hub
      ctx.fillStyle = rgba(mix(this.colors.ground, hub.color, 0.25), 1)
      ctx.beginPath()
      ctx.arc(hub.sx, hub.sy, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = rgba(hub.color, 1)
      ctx.lineWidth = rel ? 3 : 2
      ctx.stroke()
      ctx.fillStyle = rgba(hub.color, 1)
      ctx.beginPath()
      ctx.arc(hub.sx, hub.sy, r * 0.42, 0, Math.PI * 2)
      ctx.fill()
      const count = this.catCount.get(hub.id.slice(4)) ?? 0
      this.text(hub.label, hub.sx, hub.sy + r + 14, {
        size: 14,
        weight: 650,
        color: rgba(this.colors.text, 1),
        align: 'center',
        halo: true,
      })
      this.text(
        `${count} ${count === 1 ? 'item' : 'items'}`,
        hub.sx,
        hub.sy + r + 30,
        {
          size: 11,
          color: rgba(hub.color, 1),
          align: 'center',
          mono: true,
          halo: true,
        },
      )
    }

    // Items.
    const showLabels = k >= 0.5
    for (const item of this.items) {
      if (
        item.sx < -220 ||
        item.sx > this.w + 220 ||
        item.sy < -40 ||
        item.sy > this.h + 40
      )
        continue
      const hub = this.hubOf(item)
      const rel = this.related(item)
      const dim = !this.matches(item)
      const r = Math.max(3.6, 5.2 * Math.min(k, 1.6))
      ctx.globalAlpha = dim ? 0.25 : 1
      this.shape(item.item!.kind, item.sx, item.sy, r)
      ctx.fillStyle = rgba(item.color, 1)
      ctx.fill()
      ctx.strokeStyle = rgba(this.colors.ground, 1)
      ctx.lineWidth = 1.5
      ctx.stroke()
      if (this.selected === item.id || this.dragNode === item) {
        ctx.strokeStyle = rgba(this.colors.text, 0.95)
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(item.sx, item.sy, r + 6, 0, Math.PI * 2)
        ctx.stroke()
      }
      const side = item.sx < hub.sx ? -1 : 1
      ;(item as Node & { side?: number }).side = side
      if (showLabels || rel || (this.query && this.matches(item))) {
        this.text(
          item.label,
          item.sx + side * 10,
          item.sy - (k >= 1.15 ? 6 : 0),
          {
            size: 12,
            color: rgba(this.colors.text, rel ? 1 : 0.86),
            align: side < 0 ? 'right' : 'left',
            halo: true,
            weight: rel ? 650 : 500,
          },
        )
        if (k >= 1.15) {
          const names = item
            .item!.ais.map((id) => this.byId.get(`ai:${id}`)?.label)
            .filter(Boolean)
            .join(' + ')
          this.text(names || 'No AI yet', item.sx + side * 10, item.sy + 8, {
            size: 10.5,
            color: rgba(this.colors.muted, 0.9),
            align: side < 0 ? 'right' : 'left',
            halo: true,
          })
        }
      }
      ctx.globalAlpha = 1
    }

    // AIs in the middle.
    for (const ai of this.ais) {
      const r = Math.max(12, 17 * k)
      ctx.fillStyle = rgba(mix(this.colors.ground, ai.color, 0.18), 1)
      ctx.beginPath()
      ctx.arc(ai.sx, ai.sy, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = rgba(ai.color, focusNode === ai ? 1 : 0.85)
      ctx.lineWidth = focusNode === ai ? 2.5 : 1.5
      ctx.stroke()
      this.text(ai.label.slice(0, 2), ai.sx, ai.sy + 0.5, {
        size: Math.max(10, 12 * Math.min(k, 1.3)),
        weight: 700,
        color: rgba(this.colors.text, 1),
        align: 'center',
        mono: true,
      })
      const below = ai.sy >= this.toScreen(0, 0).y
      if (k >= 0.7 || focusNode === ai)
        this.text(ai.label, ai.sx, ai.sy + (below ? r + 11 : -r - 11), {
          size: 11,
          color: rgba(ai.color, 1),
          align: 'center',
          halo: true,
          weight: 600,
        })
    }

    // Keyboard focus ring.
    const keyed = this.keyFocus ? this.byId.get(this.keyFocus) : undefined
    if (keyed) {
      ctx.setLineDash([4, 4])
      ctx.strokeStyle = '#ffdf45'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      const r = keyed.type === 'hub' ? Math.max(15, 24 * k) + 10 : 14
      ctx.arc(keyed.sx, keyed.sy, r, 0, Math.PI * 2)
      ctx.stroke()
      ctx.setLineDash([])
    }
  }

  /** Light motion for the constellation: an AI reaching for an item. */
  private overlayConstellation(t: number) {
    const ctx = this.ctx
    ctx.globalCompositeOperation = 'lighter'
    if (this.showAiLinks) {
      if (t > this.nextPulse) {
        const loaded = this.items.filter((n) => n.item!.ais.length)
        if (loaded.length) {
          const item = loaded[Math.floor(Math.random() * loaded.length)]
          const ai = this.byId.get(
            `ai:${item.item!.ais[Math.floor(Math.random() * item.item!.ais.length)]}`,
          )
          if (ai) this.pulses.push({ ai, item, start: t })
        }
        this.nextPulse = t + 0.45
      }
      this.pulses = this.pulses.filter((p) => t - p.start < 1.8)
      for (const p of this.pulses) {
        const u = (t - p.start) / 1.8
        const e = u * u * (3 - 2 * u)
        const mx = ((p.ai.sx + p.item.sx) / 2) * 0.92 + this.w * 0.04
        const my = ((p.ai.sy + p.item.sy) / 2) * 0.92 + this.h * 0.04
        const x =
          (1 - e) ** 2 * p.ai.sx + 2 * (1 - e) * e * mx + e * e * p.item.sx
        const y =
          (1 - e) ** 2 * p.ai.sy + 2 * (1 - e) * e * my + e * e * p.item.sy
        this.drawGlow(x, y, 9, p.ai.color, Math.sin(u * Math.PI) * 0.9)
      }
    }
    ctx.globalCompositeOperation = 'source-over'
  }

  /** Light motion for the map: a dot travels each core-to-category line. */
  private overlayMap(t: number) {
    const ctx = this.ctx
    const k = this.cam.k
    const core = this.core!
    ctx.save()
    ctx.setTransform(
      this.dpr * k,
      0,
      0,
      this.dpr * k,
      this.dpr * (this.w / 2 - this.cam.x * k),
      this.dpr * (this.h / 2 - this.cam.y * k),
    )
    ctx.globalCompositeOperation = 'lighter'
    if (this.portrait) {
      const first = this.hubs[0]
      const last = this.hubs[this.hubs.length - 1]
      if (first && last) {
        const trunk = first.x - first.w / 2 - 22
        const top = core.y + core.h / 2 + 60
        const yy = top + ((t * 90) % Math.max(1, last.y - top))
        ctx.drawImage(this.glow(this.colors.skill), trunk - 9, yy - 9, 18, 18)
      }
    } else {
      for (const hub of this.hubs) {
        const dir = hub.x < core.x ? -1 : 1
        const x0 = core.x + (dir * core.w) / 2
        const x1 = hub.x - (dir * hub.w) / 2
        const u = (t * 0.28 + hub.phase) % 1
        const mx = (x0 + x1) / 2
        const v = 1 - u
        const x =
          v * v * v * x0 +
          3 * v * v * u * mx +
          3 * v * u * u * mx +
          u * u * u * x1
        const y =
          v * v * v * core.y +
          3 * v * v * u * core.y +
          3 * v * u * u * hub.y +
          u * u * u * hub.y
        ctx.drawImage(this.glow(hub.color), x - 9, y - 9, 18, 18)
      }
    }
    ctx.restore()
  }

  private drawMap() {
    const ctx = this.ctx
    const k = this.cam.k
    const focus =
      this.dragNode?.id ?? this.hoverId ?? this.keyFocus ?? this.selected
    const focusNode = focus ? this.byId.get(focus) : undefined
    const core = this.core!
    for (const n of this.nodes) {
      const s = this.toScreen(n.x, n.y)
      n.sx = s.x
      n.sy = s.y
      n.ss = 1
      n.depth = 1
    }
    ctx.save()
    ctx.setTransform(
      this.dpr * k,
      0,
      0,
      this.dpr * k,
      this.dpr * (this.w / 2 - this.cam.x * k),
      this.dpr * (this.h / 2 - this.cam.y * k),
    )
    const curve = (x0: number, y0: number, x1: number, y1: number) => {
      const mx = (x0 + x1) / 2
      ctx.beginPath()
      ctx.moveTo(x0, y0)
      ctx.bezierCurveTo(mx, y0, mx, y1, x1, y1)
    }

    // Core to hubs, with a soft glow line.
    if (this.portrait) {
      const trunk = this.hubs[0] ? this.hubs[0].x - this.hubs[0].w / 2 - 22 : 0
      const last = this.hubs[this.hubs.length - 1]
      ctx.strokeStyle = rgba(this.colors.skill, 0.55)
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.moveTo(core.x - core.w / 2 + 20, core.y + core.h / 2)
      ctx.bezierCurveTo(
        core.x - core.w / 2 + 20,
        core.y + core.h / 2 + 30,
        trunk,
        core.y + core.h / 2 + 20,
        trunk,
        core.y + core.h / 2 + 60,
      )
      ctx.lineTo(trunk, last ? last.y : core.y)
      ctx.stroke()
      for (const hub of this.hubs) {
        ctx.strokeStyle = rgba(hub.color, 0.8)
        ctx.beginPath()
        ctx.moveTo(trunk, hub.y)
        ctx.lineTo(hub.x - hub.w / 2, hub.y)
        ctx.stroke()
      }
    }
    for (const hub of this.portrait ? [] : this.hubs) {
      const dir = hub.x < core.x ? -1 : 1
      const x0 = core.x + (dir * core.w) / 2
      const x1 = hub.x - (dir * hub.w) / 2
      const rel = focusNode === hub
      ctx.strokeStyle = rgba(hub.color, 0.1)
      ctx.lineWidth = 7
      curve(x0, core.y, x1, hub.y)
      ctx.stroke()
      ctx.strokeStyle = rgba(hub.color, rel ? 1 : 0.7)
      ctx.lineWidth = 1.6
      ctx.stroke()
    }
    // Hubs to items.
    for (const item of this.items) {
      const hub = this.hubOf(item)
      const dir = item.x < hub.x ? -1 : 1
      const rel = this.related(item)
      const dim = !this.matches(item)
      ctx.strokeStyle = rgba(hub.color, rel ? 0.95 : dim ? 0.08 : 0.38)
      ctx.lineWidth = rel ? 1.6 : 1.1
      curve(
        hub.x + (dir * hub.w) / 2,
        hub.y,
        item.x - (dir * item.w) / 2,
        item.y,
      )
      ctx.stroke()
    }

    const box = (n: Node, fill: string, stroke: string, width: number) => {
      ctx.beginPath()
      ctx.rect(n.x - n.w / 2, n.y - n.h / 2, n.w, n.h)
      ctx.fillStyle = fill
      ctx.fill()
      ctx.strokeStyle = stroke
      ctx.lineWidth = width
      ctx.stroke()
    }
    const card = rgba(mix(this.colors.ground, this.colors.text, 0.07), 0.96)

    // Core card.
    ctx.globalCompositeOperation = 'lighter'
    ctx.drawImage(
      this.glow(this.colors.skill),
      core.x - 170,
      core.y - 110,
      340,
      220,
    )
    ctx.globalCompositeOperation = 'source-over'
    box(core, card, rgba(this.colors.skill, 0.95), 1.8)
    ctx.fillStyle = rgba(this.colors.skill, 1)
    ctx.fillRect(core.x - core.w / 2, core.y - core.h / 2, core.w, 4)
    this.text('My Workspace', core.x, core.y - 9, {
      size: 17,
      weight: 700,
      color: rgba(this.colors.text, 1),
      align: 'center',
    })
    this.text(
      `${this.items.length} items · ${this.ais.length} AIs`,
      core.x,
      core.y + 15,
      {
        size: 11.5,
        mono: true,
        color: rgba(this.colors.muted, 1),
        align: 'center',
      },
    )

    // Hub cards.
    for (const hub of this.hubs) {
      const mine = this.items.filter((it) => this.hubOf(it) === hub)
      const drop = this.dropHub === hub
      const rel = focusNode === hub
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = rel || drop ? 0.7 : 0.35
      ctx.drawImage(this.glow(hub.color), hub.x - 150, hub.y - 80, 300, 160)
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      box(hub, card, rgba(hub.color, 1), rel || drop ? 2.4 : 1.4)
      ctx.fillStyle = rgba(hub.color, 1)
      ctx.fillRect(hub.x - hub.w / 2, hub.y - hub.h / 2, 5, hub.h)
      if (drop) {
        ctx.setLineDash([6, 5])
        ctx.strokeStyle = rgba(this.colors.skill, 1)
        ctx.lineWidth = 2
        ctx.strokeRect(
          hub.x - hub.w / 2 - 8,
          hub.y - hub.h / 2 - 8,
          hub.w + 16,
          hub.h + 16,
        )
        ctx.setLineDash([])
      }
      const left = hub.x - hub.w / 2 + 18
      this.text(hub.label, left, hub.y - 13, {
        size: 15,
        weight: 700,
        color: rgba(this.colors.text, 1),
        maxWidth: hub.w - 30,
      })
      this.text(
        `${mine.length} ${mine.length === 1 ? 'item' : 'items'}`,
        left,
        hub.y + 6,
        {
          size: 11,
          mono: true,
          color: rgba(hub.color, 1),
        },
      )
      // Kind mix bar.
      const counts = (['skill', 'agent', 'council'] as GraphKind[]).map(
        (kind) =>
          [kind, mine.filter((m) => m.item!.kind === kind).length] as const,
      )
      let bx = left
      const bw = hub.w - 36
      for (const [kind, c] of counts) {
        if (!c) continue
        const seg = (bw * c) / Math.max(1, mine.length)
        ctx.fillStyle = rgba(this.colors[kind], 0.95)
        ctx.fillRect(bx, hub.y + 21, Math.max(2, seg - 2), 4)
        bx += seg
      }
    }

    // Item pills, only the ones on screen.
    const textOn = k >= 0.42
    const view = {
      x0: this.cam.x - this.w / 2 / k,
      x1: this.cam.x + this.w / 2 / k,
      y0: this.cam.y - this.h / 2 / k,
      y1: this.cam.y + this.h / 2 / k,
    }
    for (const item of this.items) {
      if (
        item.x + item.w / 2 < view.x0 ||
        item.x - item.w / 2 > view.x1 ||
        item.y + item.h / 2 < view.y0 ||
        item.y - item.h / 2 > view.y1
      )
        continue
      const hub = this.hubOf(item)
      const rel = this.related(item)
      const dim = !this.matches(item)
      ctx.globalAlpha = dim ? 0.25 : 1
      const sel = this.selected === item.id || this.dragNode === item
      if (sel || rel) {
        ctx.globalCompositeOperation = 'lighter'
        ctx.drawImage(
          this.glow(hub.color),
          item.x - item.w / 2 - 20,
          item.y - 30,
          item.w + 40,
          60,
        )
        ctx.globalCompositeOperation = 'source-over'
      }
      if (item.item?.pending && !sel) ctx.setLineDash([4, 3])
      box(
        item,
        rgba(
          mix(this.colors.ground, this.colors.text, sel ? 0.13 : 0.05),
          0.97,
        ),
        sel
          ? rgba(this.colors.text, 0.95)
          : rel
            ? rgba(hub.color, 1)
            : rgba(this.colors.text, item.item?.pending ? 0.32 : 0.16),
        sel ? 1.6 : 1,
      )
      if (item.item?.pending && !sel) ctx.setLineDash([])
      const x0 = item.x - item.w / 2
      this.shape(item.item!.kind, x0 + 15, item.y, 4.6)
      ctx.fillStyle = rgba(item.color, 1)
      ctx.fill()
      if (textOn) {
        this.text(item.label, x0 + 28, item.y + 0.5, {
          size: 13,
          color: rgba(this.colors.text, 0.95),
        })
      } else {
        ctx.fillStyle = rgba(this.colors.text, 0.35)
        ctx.fillRect(x0 + 28, item.y - 2, item.w - 50, 4)
      }
      // One small square per AI that loads it.
      item.item!.ais.forEach((id, i) => {
        const ai = this.byId.get(`ai:${id}`)
        if (!ai) return
        ctx.fillStyle = rgba(ai.color, 1)
        ctx.fillRect(item.x + item.w / 2 - 12 - i * 10, item.y - 3, 6, 6)
      })
      ctx.globalAlpha = 1
    }
    const keyed = this.keyFocus ? this.byId.get(this.keyFocus) : undefined
    if (keyed && keyed.w) {
      ctx.setLineDash([5, 4])
      ctx.strokeStyle = '#ffdf45'
      ctx.lineWidth = 2.5 / k
      ctx.strokeRect(
        keyed.x - keyed.w / 2 - 6,
        keyed.y - keyed.h / 2 - 6,
        keyed.w + 12,
        keyed.h + 12,
      )
      ctx.setLineDash([])
    }
    ctx.restore()
  }
}
