import { useId, type CSSProperties } from 'react'
import { useTheme } from '@/theme/ThemeProvider'
import { THEMES, type ThemeId } from '@/theme/themes'

const NOISE =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='2'/><feColorMatrix values='0 0 0 0 .2 0 0 0 0 .2 0 0 0 0 .2 0 0 0 .09 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")"

interface Tile {
  /** The mini page behind the headline. */
  page: CSSProperties
  font: string
  weight: number
  color: CSSProperties['color']
  headline?: CSSProperties
  more: string
  moreStyle?: CSSProperties
  button: CSSProperties
  skillDot: string
  agentDot: string
  /** A frosted panel behind the headline (the two Spatial themes). */
  glass?: CSSProperties
}

/**
 * Each tile is a small live preview drawn in the theme's own font and colors,
 * so what you pick is what you get. The values mirror `themes.ts` and
 * `themes.css`; they are inline so the tiles look right under every theme.
 */
const TILES: Record<ThemeId, Tile> = {
  t1: {
    page: { background: '#fafafa', border: '1px solid #d1d1d1' },
    font: "'Inter', sans-serif",
    weight: 600,
    color: '#242424',
    more: '#0f6cbd',
    button: { background: '#0f6cbd', color: '#fff' },
    skillDot: '#0f6cbd',
    agentDot: '#c4314b',
  },
  t2: {
    page: { background: `${NOISE}, #fdfbf7`, border: '1px solid #1a1a1a' },
    font: "'Lora', serif",
    weight: 600,
    color: '#1a1a1a',
    more: '#1a1a1a',
    button: { background: '#1a1a1a', color: '#fdfbf7' },
    skillDot: '#fad628',
    agentDot: '#6142ff',
  },
  t3: {
    page: { background: '#1e1e1e', border: '1px solid #4b4b4b' },
    font: "'IBM Plex Sans', sans-serif",
    weight: 700,
    color: '#f1f1f1',
    more: '#6caeff',
    button: { background: '#2272d6', color: '#fff' },
    skillDot: '#378ef0',
    agentDot: '#f0616d',
  },
  t4: {
    page: {
      background: '#ece7fa',
      border: '2px solid #7c5cff',
      boxShadow: '5px 5px 0 #cbc2ea',
    },
    font: "'Nunito', sans-serif",
    weight: 800,
    color: '#2b2150',
    more: '#5b3fe0',
    button: {
      background: '#6a48f2',
      color: '#fff',
      boxShadow: '3px 3px 0 #3b25a8',
    },
    skillDot: '#f5b700',
    agentDot: '#7c5cff',
  },
  t5: {
    page: {
      background:
        'linear-gradient(rgba(139,140,255,.08) 1px,transparent 1px) 0 0/16px 16px,linear-gradient(90deg,rgba(139,140,255,.08) 1px,transparent 1px) 0 0/16px 16px,#08090c',
      border: '1px solid rgba(139,140,255,.6)',
      boxShadow:
        '0 0 18px rgba(139,140,255,.4), inset 0 0 14px rgba(139,140,255,.12)',
    },
    font: "'Space Mono', monospace",
    weight: 700,
    color: '#ecedf8',
    headline: { textShadow: '0 0 14px rgba(139,140,255,.6)' },
    more: '#a5a6ff',
    moreStyle: { textShadow: '0 0 16px rgba(139,140,255,.9)' },
    button: {
      background: '#8b8cff',
      color: '#0a0a14',
      boxShadow: '0 0 14px rgba(139,140,255,.7)',
    },
    skillDot: '#f5e05a',
    agentDot: '#8b8cff',
  },
  t6: {
    page: { background: '#fff', border: '1px solid #0a0a0a' },
    font: "'DM Sans', sans-serif",
    weight: 700,
    color: '#0a0a0a',
    more: '#0a0a0a',
    button: { background: '#fad628', color: '#0a0a0a' },
    skillDot: '#fad628',
    agentDot: '#6142ff',
  },
  t7a: {
    page: {
      background:
        'radial-gradient(120px 90px at 15% 20%,rgba(250,214,40,.75),transparent 70%),radial-gradient(140px 100px at 90% 85%,rgba(255,226,120,.8),transparent 70%),radial-gradient(90px 70px at 85% 5%,rgba(140,120,255,.35),transparent 70%),#fbfaf4',
      border: '1px solid rgba(214,176,0,.45)',
    },
    font: "'Inter', sans-serif",
    weight: 600,
    color: '#1b1a14',
    more: '#7a6000',
    button: {
      background: '#fad628',
      color: '#1b1500',
      boxShadow: '0 0 0 1px rgba(160,130,0,.5)',
    },
    skillDot: '#fad628',
    agentDot: '#6142ff',
    glass: {
      background: 'rgba(255,255,255,.6)',
      backdropFilter: 'blur(14px)',
      border: '1px solid rgba(255,255,255,.95)',
      boxShadow:
        '0 0 0 1px rgba(214,176,0,.35), 0 8px 20px rgba(160,130,0,.15)',
    },
  },
  t7b: {
    page: {
      background:
        'radial-gradient(120px 90px at 15% 20%,rgba(111,82,255,.7),transparent 70%),radial-gradient(140px 100px at 90% 85%,rgba(70,60,200,.6),transparent 70%),#120f1e',
      border: '1px solid rgba(150,130,255,.45)',
    },
    font: "'Inter', sans-serif",
    weight: 600,
    color: '#f3f0ff',
    more: '#b3a5ff',
    button: { background: '#6f52ff', color: '#fff' },
    skillDot: '#fad628',
    agentDot: '#7f66ff',
    glass: {
      background: 'rgba(200,190,255,.12)',
      backdropFilter: 'blur(14px)',
      border: '1px solid rgba(180,165,255,.45)',
      boxShadow: '0 8px 20px rgba(0,0,0,.35)',
    },
  },
}

function Preview({ tile }: { tile: Tile }) {
  const inner = (
    <>
      <div
        style={{
          fontFamily: tile.font,
          fontWeight: tile.weight,
          color: tile.color,
          fontSize: 27,
          lineHeight: 0.98,
          letterSpacing: '-0.03em',
          ...tile.headline,
        }}
      >
        Achieve
        <br />
        <span style={{ color: tile.more, ...tile.moreStyle }}>More.</span>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <span
          style={{
            font: "600 11px 'Inter', sans-serif",
            padding: '6px 10px',
            ...tile.button,
          }}
        >
          Start building
        </span>
        <span className="size-2.5" style={{ background: tile.skillDot }} />
        <span className="size-2.5" style={{ background: tile.agentDot }} />
      </div>
    </>
  )
  return (
    <div className="min-h-[150px] p-3.5" style={tile.page}>
      {tile.glass ? (
        <div className="p-3" style={tile.glass}>
          {inner}
        </div>
      ) : (
        inner
      )}
    </div>
  )
}

/**
 * The only appearance setting: eight themes, shown as live mini previews.
 * Saved in this browser.
 */
export function ThemePicker() {
  const { themeId, setTheme } = useTheme()
  const labelId = useId()
  return (
    <div>
      <p id={labelId} className="font-semibold">
        Theme
      </p>
      <p className="mb-4 mt-1 text-xs text-fg-muted">
        Pick one look. The layout and features are the same in every theme, with
        square corners everywhere. Skill, agent and council colors change with
        the theme. Saved in this browser.
      </p>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className="grid grid-cols-2 gap-4 sm:grid-cols-3"
      >
        {THEMES.map((theme) => {
          const on = theme.id === themeId
          return (
            <button
              key={theme.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setTheme(theme.id)}
              className={`block text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-fg ${
                on ? 'outline-3 outline-offset-4 outline-accent-fg' : ''
              }`}
            >
              <Preview tile={TILES[theme.id]} />
              <span className="mt-2 block text-sm font-semibold">
                {theme.name}
                {on ? <span className="sr-only"> (selected)</span> : null}
                {on ? ' ✓' : ''}
              </span>
              <span className="block text-xs text-fg-muted">{theme.blurb}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
