import type { ReactNode } from 'react'

/**
 * Hand-drawn banner art. Every banner is plain SVG that takes its colors from
 * the theme variables, so one banner looks right under all eight themes:
 * outlines use the text color, fills use the skill, agent and council colors
 * of the theme. The wobble comes from a seeded generator, so a banner draws
 * the same way every time.
 */

export type BannerArtId =
  'hills' | 'helix' | 'contour' | 'paper' | 'scribble' | 'graph'

const W = 1200
const H = 240

const INK = 'var(--lm-text)'
const SKILL = 'var(--lm-skill)'
const AGENT = 'var(--lm-agent)'
const COUNCIL = 'var(--lm-council)'

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const f = (n: number) => Math.round(n * 10) / 10

/** A pen line through points, with a small shake. */
function pen(points: [number, number][], seed: number, shake = 1.6) {
  const r = rng(seed)
  const p = points.map(([x, y]) => [
    x + (r() - 0.5) * shake,
    y + (r() - 0.5) * shake,
  ])
  let d = `M${f(p[0][0])} ${f(p[0][1])}`
  for (let i = 1; i < p.length - 1; i++) {
    const mx = (p[i][0] + p[i + 1][0]) / 2
    const my = (p[i][1] + p[i + 1][1]) / 2
    d += `Q${f(p[i][0])} ${f(p[i][1])} ${f(mx)} ${f(my)}`
  }
  const last = p[p.length - 1]
  return d + `L${f(last[0])} ${f(last[1])}`
}

function wave(y: number, amp: number, len: number, phase: number, step = 40) {
  const pts: [number, number][] = []
  for (let x = -step; x <= W + step; x += step)
    pts.push([x, y + Math.sin((x / len) * Math.PI * 2 + phase) * amp])
  return pts
}

function blob(cx: number, cy: number, rad: number, seed: number, n = 9) {
  const r = rng(seed)
  const pts: [number, number][] = []
  for (let i = 0; i <= n; i++) {
    const a = ((i % n) / n) * Math.PI * 2
    const k = rad * (0.82 + r() * 0.3)
    pts.push([cx + Math.cos(a) * k, cy + Math.sin(a) * k])
  }
  return pen(pts, seed + 1, 1) + 'Z'
}

function Line({
  d,
  w = 2.6,
  color = INK,
  dash,
}: {
  d: string
  w?: number
  color?: string
  dash?: string
}) {
  return (
    <path
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={w}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={dash}
    />
  )
}

function Shape({
  d,
  fill,
  w = 2.6,
  opacity = 1,
}: {
  d: string
  fill: string
  w?: number
  opacity?: number
}) {
  return (
    <path
      d={d}
      fill={fill}
      fillOpacity={opacity}
      stroke={INK}
      strokeWidth={w}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  )
}

/*
 * Kept deliberately quiet (owner, 2026-12-16): one or two simple shapes, thin
 * pen lines, soft fills of the theme colors, plenty of empty paper.
 */

function Hills() {
  const hill = (
    y: number,
    amp: number,
    len: number,
    phase: number,
    seed: number,
  ) =>
    pen(wave(y, amp, len, phase), seed, 2) +
    `L${W + 40} ${H + 10}L-40 ${H + 10}Z`
  return (
    <>
      <circle
        cx="1020"
        cy="74"
        r="30"
        fill={SKILL}
        fillOpacity="0.5"
        stroke={INK}
        strokeWidth="2"
      />
      <Shape
        d={hill(160, 22, 560, 0.8, 31)}
        fill={AGENT}
        opacity={0.18}
        w={2}
      />
      <Shape
        d={hill(196, 16, 420, 2.6, 32)}
        fill={COUNCIL}
        opacity={0.3}
        w={2}
      />
    </>
  )
}

function Helix() {
  const a: [number, number][] = []
  const b: [number, number][] = []
  for (let x = -20; x <= W + 20; x += 24) {
    const t = (x / 360) * Math.PI * 2
    a.push([x, 120 + Math.sin(t) * 46])
    b.push([x, 120 - Math.sin(t) * 46])
  }
  return (
    <>
      <Line d={pen(a, 5, 1.6)} w={2.2} color={SKILL} />
      <Line d={pen(b, 6, 1.6)} w={2.2} color={AGENT} />
      {[180, 540, 900].map((x) => (
        <circle
          key={x}
          cx={x}
          cy={120}
          r="8"
          fill={COUNCIL}
          fillOpacity="0.7"
          stroke={INK}
          strokeWidth="2"
        />
      ))}
    </>
  )
}

function Contour() {
  const rings = []
  for (let i = 0; i < 4; i++)
    rings.push(
      <Line
        key={i}
        d={blob(960, 120, 34 + i * 30, 40 + i, 11)}
        w={1.8}
        color={INK}
      />,
    )
  return (
    <>
      <path d={blob(960, 120, 34, 40, 11)} fill={COUNCIL} fillOpacity="0.3" />
      <g opacity="0.7">{rings}</g>
    </>
  )
}

function Paper() {
  const one =
    pen(
      [
        [-20, 120],
        [260, 100],
        [520, 130],
        [760, 108],
        [760, 260],
        [-20, 260],
      ],
      11,
      2,
    ) + 'Z'
  const two =
    pen(
      [
        [560, 150],
        [820, 132],
        [1220, 156],
        [1220, 260],
        [560, 260],
      ],
      12,
      2,
    ) + 'Z'
  return (
    <>
      <Shape d={one} fill={AGENT} opacity={0.2} w={2} />
      <Shape d={two} fill={SKILL} opacity={0.35} w={2} />
    </>
  )
}

function Scribble() {
  const hatch = (x0: number, w: number, color: string, seed: number) => (
    <g
      key={seed}
      stroke={color}
      strokeWidth="2.4"
      fill="none"
      strokeLinecap="round"
      opacity="0.8"
    >
      {Array.from({ length: Math.floor(w / 16) }, (_, i) => (
        <path
          key={i}
          d={pen(
            [
              [x0 + i * 16, 190],
              [x0 + i * 16 + 24, 110],
            ],
            seed + i,
            2,
          )}
        />
      ))}
    </g>
  )
  return (
    <>
      {hatch(120, 200, AGENT, 1)}
      {hatch(820, 220, SKILL, 40)}
      <Line d={pen(wave(100, 12, 160, 0, 24), 5, 1.6)} w={2} />
    </>
  )
}

function Graph() {
  const grid = []
  for (let x = 0; x <= W; x += 48)
    grid.push(<line key={`v${x}`} x1={x} y1="0" x2={x} y2={H} />)
  for (let y = 0; y <= H; y += 48)
    grid.push(<line key={`h${y}`} x1="0" y1={y} x2={W} y2={y} />)
  const line = pen(
    [
      [60, 190],
      [300, 160],
      [560, 150],
      [820, 100],
      [1120, 64],
    ],
    14,
    2,
  )
  return (
    <>
      <g stroke={INK} strokeOpacity="0.1" strokeWidth="1">
        {grid}
      </g>
      <Line d={line} w={2.4} color={AGENT} />
      {[
        [300, 160],
        [820, 100],
        [1120, 64],
      ].map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r="8"
          fill={i === 1 ? COUNCIL : SKILL}
          fillOpacity="0.8"
          stroke={INK}
          strokeWidth="2"
        />
      ))}
    </>
  )
}

const ART: Record<BannerArtId, () => ReactNode> = {
  hills: Hills,
  helix: Helix,
  contour: Contour,
  paper: Paper,
  scribble: Scribble,
  graph: Graph,
}

export function BannerArt({
  id,
  className,
}: {
  id: BannerArtId
  className?: string
}) {
  const Art = ART[id]
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className={className}
      style={{ display: 'block', width: '100%', height: '100%' }}
    >
      <Art />
    </svg>
  )
}
