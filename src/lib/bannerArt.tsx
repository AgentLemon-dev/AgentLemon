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
const PAPER = 'var(--lm-surface-2)'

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

function Hills() {
  const hill = (
    y: number,
    amp: number,
    len: number,
    phase: number,
    seed: number,
  ) =>
    pen(wave(y, amp, len, phase), seed, 2.4) +
    `L${W + 40} ${H + 10}L-40 ${H + 10}Z`
  const rays = Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2
    return pen(
      [
        [980 + Math.cos(a) * 56, 62 + Math.sin(a) * 56],
        [980 + Math.cos(a) * 82, 62 + Math.sin(a) * 82],
      ],
      90 + i,
      3,
    )
  })
  const birds = [
    [220, 52],
    [262, 36],
    [310, 58],
  ].map(([x, y], i) =>
    pen(
      [
        [x - 14, y],
        [x - 6, y - 9],
        [x, y],
        [x + 6, y - 9],
        [x + 14, y],
      ],
      120 + i,
      1,
    ),
  )
  return (
    <>
      <path
        d={blob(980, 62, 40, 7)}
        fill={SKILL}
        stroke={INK}
        strokeWidth="2.6"
      />
      {rays.map((d, i) => (
        <Line key={i} d={d} />
      ))}
      {birds.map((d, i) => (
        <Line key={i} d={d} w={2.2} />
      ))}
      <Shape d={hill(150, 26, 520, 0.6, 31)} fill={AGENT} opacity={0.35} />
      <Shape d={hill(180, 22, 420, 2.4, 32)} fill={COUNCIL} opacity={0.55} />
      <Shape d={hill(214, 14, 340, 4.2, 33)} fill={SKILL} opacity={0.5} />
    </>
  )
}

function Helix() {
  const a: [number, number][] = []
  const b: [number, number][] = []
  for (let x = -20; x <= W + 20; x += 24) {
    const t = (x / 300) * Math.PI * 2
    a.push([x, 120 + Math.sin(t) * 62])
    b.push([x, 120 - Math.sin(t) * 62])
  }
  const rungs = []
  for (let x = 40; x < W; x += 60) {
    const t = (x / 300) * Math.PI * 2
    rungs.push(
      pen(
        [
          [x, 120 + Math.sin(t) * 62],
          [x, 120 - Math.sin(t) * 62],
        ],
        x,
        3,
      ),
    )
  }
  const dots = []
  for (let x = 40; x < W; x += 120) {
    const t = (x / 300) * Math.PI * 2
    dots.push(
      <circle
        key={`a${x}`}
        cx={x}
        cy={120 + Math.sin(t) * 62}
        r="9"
        fill={SKILL}
        stroke={INK}
        strokeWidth="2.4"
      />,
      <circle
        key={`b${x}`}
        cx={x + 60}
        cy={120 - Math.sin(((x + 60) / 300) * Math.PI * 2) * 62}
        r="9"
        fill={AGENT}
        stroke={INK}
        strokeWidth="2.4"
      />,
    )
  }
  return (
    <>
      {rungs.map((d, i) => (
        <Line key={i} d={d} w={1.6} dash="2 7" />
      ))}
      <Line d={pen(a, 5, 2)} w={3.2} color={SKILL} />
      <Line d={pen(b, 6, 2)} w={3.2} color={AGENT} />
      <Line d={pen(a, 5, 2)} w={1.2} />
      <Line d={pen(b, 6, 2)} w={1.2} />
      {dots}
      <path
        d={blob(1090, 52, 22, 9, 7)}
        fill={COUNCIL}
        stroke={INK}
        strokeWidth="2.4"
      />
    </>
  )
}

function Contour() {
  const rings = []
  for (let i = 0; i < 9; i++) {
    rings.push(
      <Line
        key={i}
        d={blob(780, 150, 26 + i * 26, 40 + i, 11)}
        w={i % 3 === 0 ? 2.8 : 1.6}
      />,
    )
  }
  const small = []
  for (let i = 0; i < 5; i++)
    small.push(
      <Line key={i} d={blob(190, 70, 14 + i * 17, 70 + i, 9)} w={1.6} />,
    )
  return (
    <>
      <path d={blob(780, 150, 84, 41, 11)} fill={COUNCIL} fillOpacity="0.45" />
      <path d={blob(190, 70, 33, 71, 9)} fill={SKILL} fillOpacity="0.6" />
      {rings}
      {small}
      <Line
        d={pen(
          [
            [420, 206],
            [470, 192],
            [520, 200],
            [570, 184],
          ],
          77,
          3,
        )}
        w={2}
        dash="3 8"
      />
    </>
  )
}

function Paper() {
  const sheets: [string, string, number][] = [
    [
      pen(
        [
          [-20, 80],
          [200, 60],
          [420, 96],
          [600, 70],
          [600, 260],
          [-20, 260],
        ],
        11,
        3,
      ) + 'Z',
      COUNCIL,
      0.55,
    ],
    [
      pen(
        [
          [380, 130],
          [640, 100],
          [900, 140],
          [1220, 96],
          [1220, 260],
          [380, 260],
        ],
        12,
        3,
      ) + 'Z',
      AGENT,
      0.4,
    ],
    [
      pen(
        [
          [780, 190],
          [960, 170],
          [1220, 200],
          [1220, 260],
          [780, 260],
        ],
        13,
        3,
      ) + 'Z',
      SKILL,
      0.8,
    ],
  ]
  return (
    <>
      <rect x="-10" y="-10" width={W + 20} height={H + 20} fill={PAPER} />
      {sheets.map(([d], i) => (
        <g key={i} transform={`translate(5 6)`}>
          <path d={d} fill={INK} fillOpacity="0.18" />
        </g>
      ))}
      {sheets.map(([d, c, o], i) => (
        <Shape key={i} d={d} fill={c} opacity={o} />
      ))}
      <path
        d={blob(150, 52, 26, 3, 7)}
        fill={SKILL}
        stroke={INK}
        strokeWidth="2.6"
      />
    </>
  )
}

function Scribble() {
  const hatch = (
    x0: number,
    y0: number,
    w: number,
    h: number,
    color: string,
    seed: number,
  ) => {
    const out = []
    for (let i = 0; i < w / 14; i++) {
      out.push(
        pen(
          [
            [x0 + i * 14, y0 + h],
            [x0 + i * 14 + 26, y0],
          ],
          seed + i,
          2.5,
        ),
      )
    }
    return (
      <g
        key={seed}
        stroke={color}
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      >
        {out.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
    )
  }
  const star = (cx: number, cy: number, r: number, seed: number) => {
    const pts: [number, number][] = []
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2
      const k = i % 2 ? r * 0.45 : r
      pts.push([cx + Math.cos(a) * k, cy + Math.sin(a) * k])
    }
    return (
      <path
        d={pen(pts, seed, 2) + 'Z'}
        fill={SKILL}
        stroke={INK}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    )
  }
  return (
    <>
      {hatch(40, 40, 220, 150, AGENT, 1)}
      {hatch(520, 80, 260, 130, COUNCIL, 40)}
      {hatch(930, 30, 200, 160, SKILL, 80)}
      <Line d={pen(wave(120, 20, 140, 0, 20), 5, 2)} w={3} />
      <Line d={pen(wave(176, 12, 90, 2, 16), 6, 2)} w={2} dash="1 9" />
      {star(340, 60, 30, 7)}
      {star(880, 170, 24, 8)}
      {star(1110, 200, 16, 9)}
    </>
  )
}

function Graph() {
  const grid = []
  for (let x = 0; x <= W; x += 40)
    grid.push(<line key={`v${x}`} x1={x} y1="0" x2={x} y2={H} />)
  for (let y = 0; y <= H; y += 40)
    grid.push(<line key={`h${y}`} x1="0" y1={y} x2={W} y2={y} />)
  const line = pen(
    [
      [40, 200],
      [220, 170],
      [380, 184],
      [560, 120],
      [740, 138],
      [920, 70],
      [1100, 40],
    ],
    14,
    3,
  )
  return (
    <>
      <g stroke={INK} strokeOpacity="0.16" strokeWidth="1">
        {grid}
      </g>
      <Line d={line} w={5} color={AGENT} />
      <Line d={line} w={1.4} />
      {[
        [220, 170],
        [560, 120],
        [920, 70],
      ].map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r="10"
          fill={i === 1 ? COUNCIL : SKILL}
          stroke={INK}
          strokeWidth="2.4"
        />
      ))}
      <Line
        d={pen(
          [
            [1040, 44],
            [1096, 36],
            [1084, 88],
          ],
          15,
          2,
        )}
        w={2.6}
      />
      <path
        d={blob(1126, 40, 20, 5, 7)}
        fill={SKILL}
        stroke={INK}
        strokeWidth="2.4"
      />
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
