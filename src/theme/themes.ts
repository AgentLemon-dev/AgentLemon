/**
 * The eight themes. A theme is the only appearance setting: it carries the
 * page colors, the colors of the three item kinds (skill, agent, council),
 * the fonts, and (in `themes.css`) the shape and material. The pre-paint
 * script in `index.html` gets the same data from this module at build time,
 * so the two cannot drift apart.
 *
 * Owner decision 2026-12-16: boxy and square everywhere, buttons included;
 * the old Mode, background and accent pickers are gone.
 */

export type ThemeId = 't1' | 't2' | 't3' | 't4' | 't5' | 't6' | 't7a' | 't7b'

/**
 * Skill, agent and council colors on the helix. The council is where skills
 * and agents meet, so it is a mix of the two: blue and red give purple,
 * yellow and violet give green. Pick the council color the same way for any
 * new theme. Dot colors are "r,g,b".
 */
export interface ItemColors {
  skill: string
  /** Skill word on the helix: darker on light pages so it reads. */
  skillText: string
  /** The ring around a skill dot on a light page. */
  skillRim: string
  agent: string
  agentText: string
  council: string
  councilText: string
}

export interface ThemeDef {
  id: ThemeId
  name: string
  blurb: string
  /** Dark pages get the `dark` class so `dark:` utilities apply. */
  dark: boolean
  /** Google Fonts families (the css2 `family=` values) this theme needs. */
  fonts: string[]
  tokens: Record<string, string>
  items: ItemColors
}

export const DEFAULT_THEME: ThemeId = 't6'

/** What a visitor who only ever chose Mode gets (owner, 2026-12-16). */
export const LEGACY_MODE_THEME = { light: 't1', dark: 't5' } as const

export const THEME_KEY = 'agentlemon.theme'
/** The old Mode key. Read once to migrate, never written again. */
export const LEGACY_MODE_KEY = 'agentlemon:theme'

const LIGHT_STATUS = {
  '--lm-success-text': '#046e50',
  '--lm-danger-text': '#be123c',
  '--lm-warning-text': '#715a00',
}
const DARK_STATUS = {
  '--lm-success-text': '#6ee7b7',
  '--lm-danger-text': '#fda4af',
  '--lm-warning-text': '#fad628',
}

const LIGHT_SHADOW = '0 18px 40px -20px rgb(28 24 20 / 0.28)'
const DARK_SHADOW = '0 18px 40px -18px rgb(0 0 0 / 0.8)'

const LIGHT_ITEMS = {
  skill: '250,214,40',
  skillText: '#715a00',
  skillRim: '#a98800',
  agent: '97,66,255',
  agentText: '#573be6',
  council: '34,197,94',
  councilText: '#126a33',
}
const DARK_ITEMS = {
  skill: '250,214,40',
  skillText: '#fad628',
  skillRim: '#fad628',
  agent: '127,102,255',
  agentText: '#a391ff',
  council: '34,197,94',
  councilText: '#22c55e',
}

function theme(
  def: Omit<ThemeDef, 'tokens'> & { tokens: Record<string, string> },
): ThemeDef {
  return {
    ...def,
    tokens: {
      '--lm-lemon': '#fad628',
      '--lm-scrim': '#1c1814',
      ...(def.dark ? DARK_STATUS : LIGHT_STATUS),
      ...def.tokens,
    },
  }
}

const rgb = (value: string) => `rgb(${value.split(',').join(' ')})`

/** The four item colors every theme sets, as CSS variables. */
function itemTokens(items: ItemColors, rim: string, agentDot: string) {
  return {
    '--lm-skill': rgb(items.skill),
    '--lm-agent': agentDot,
    '--lm-council': rgb(items.council),
    '--lm-dot-agent': agentDot,
    '--lm-dot-skill-rim': rim,
  }
}

function build(
  id: ThemeId,
  name: string,
  blurb: string,
  dark: boolean,
  fonts: string[],
  colors: Record<string, string>,
  items: ItemColors,
  agentDot: string,
): ThemeDef {
  return theme({
    id,
    name,
    blurb,
    dark,
    fonts,
    items,
    tokens: {
      ...colors,
      '--lm-shadow':
        colors['--lm-shadow'] ?? (dark ? DARK_SHADOW : LIGHT_SHADOW),
      ...itemTokens(items, items.skillRim, agentDot),
    },
  })
}

export const THEMES: readonly ThemeDef[] = [
  build(
    't1',
    'Fluent 2',
    'Clean light, blue and red',
    false,
    ['Inter:wght@400;500;600;700'],
    {
      '--lm-bg': '#fafafa',
      '--lm-surface': '#ffffff',
      '--lm-surface-2': '#f0f0f0',
      '--lm-text': '#242424',
      '--lm-muted': '#616161',
      '--lm-border': '#d1d1d1',
      '--lm-accent': '#0f6cbd',
      '--lm-accent-ink': '#ffffff',
      '--lm-accent-text': '#0f6cbd',
    },
    {
      skill: '15,108,189',
      skillText: '#0f6cbd',
      skillRim: '#0b4f8a',
      agent: '196,49,75',
      agentText: '#c4314b',
      council: '112,72,168',
      councilText: '#6b3fa3',
    },
    '#c4314b',
  ),
  build(
    't2',
    'E-Ink Paper',
    'Paper, ink, serif',
    false,
    [
      'Lora:wght@400;600;700',
      'IBM+Plex+Sans:wght@400;500;600',
      'Space+Mono:wght@400;700',
    ],
    {
      '--lm-bg': '#fdfbf7',
      '--lm-surface': '#fdfbf7',
      '--lm-surface-2': '#f0ede6',
      '--lm-text': '#1a1a1a',
      '--lm-muted': '#5c5a55',
      '--lm-border': '#1a1a1a',
      '--lm-accent': '#1a1a1a',
      '--lm-accent-ink': '#fdfbf7',
      '--lm-accent-text': '#1a1a1a',
    },
    LIGHT_ITEMS,
    '#6142ff',
  ),
  build(
    't3',
    'Adobe Spectrum',
    'Dark, blue and coral',
    true,
    ['IBM+Plex+Sans:wght@400;500;600;700'],
    {
      '--lm-bg': '#1e1e1e',
      '--lm-surface': '#2c2c2c',
      '--lm-surface-2': '#3a3a3a',
      '--lm-text': '#f1f1f1',
      '--lm-muted': '#b4b4b4',
      '--lm-border': '#4b4b4b',
      '--lm-accent': '#2272d6',
      '--lm-accent-ink': '#ffffff',
      '--lm-accent-text': '#6caeff',
    },
    {
      skill: '55,142,240',
      skillText: '#6caeff',
      skillRim: '#378ef0',
      agent: '240,97,109',
      agentText: '#ff8a93',
      council: '168,112,214',
      councilText: '#c79cf2',
    },
    '#f0616d',
  ),
  build(
    't4',
    'Clay Sharp',
    'Purple, hard shadows',
    false,
    ['Nunito:wght@400;600;800'],
    {
      '--lm-bg': '#ece7fa',
      '--lm-surface': '#f6f3ff',
      '--lm-surface-2': '#e2dbf7',
      '--lm-text': '#2b2150',
      '--lm-muted': '#5b5185',
      '--lm-border': '#7c5cff',
      '--lm-accent': '#6a48f2',
      '--lm-accent-ink': '#ffffff',
      '--lm-accent-text': '#5b3fe0',
    },
    {
      skill: '245,183,0',
      skillText: '#8a6500',
      skillRim: '#b88600',
      agent: '124,92,255',
      agentText: '#5b3fe0',
      council: '34,197,94',
      councilText: '#126a33',
    },
    '#7c5cff',
  ),
  build(
    't5',
    'HUD Modern Dark',
    'Purple glow, grid, mono',
    true,
    ['Inter:wght@400;500;600;700', 'Space+Mono:wght@400;700'],
    {
      '--lm-bg': '#08090c',
      '--lm-surface': '#0f1022',
      '--lm-surface-2': '#171936',
      '--lm-text': '#ecedf8',
      '--lm-muted': '#9a9ec2',
      '--lm-border': '#3b3d8a',
      '--lm-accent': '#8b8cff',
      '--lm-accent-ink': '#0a0a14',
      '--lm-accent-text': '#a5a6ff',
      '--lm-shadow': '0 0 18px rgb(139 140 255 / 0.25)',
    },
    {
      skill: '245,224,90',
      skillText: '#f5e05a',
      skillRim: '#f5e05a',
      agent: '139,140,255',
      agentText: '#a5a6ff',
      council: '74,222,154',
      councilText: '#4ade9a',
    },
    '#8b8cff',
  ),
  build(
    't6',
    'Swiss Minimal',
    'White, black, lemon',
    false,
    ['DM+Sans:wght@400;500;600;700'],
    {
      '--lm-bg': '#ffffff',
      '--lm-surface': '#ffffff',
      '--lm-surface-2': '#f2f2f2',
      '--lm-text': '#0a0a0a',
      '--lm-muted': '#666666',
      '--lm-border': '#0a0a0a',
      '--lm-accent': '#fad628',
      '--lm-accent-ink': '#000000',
      '--lm-accent-text': '#0a0a0a',
    },
    {
      skill: '250,214,40',
      skillText: '#8a6d00',
      skillRim: '#0a0a0a',
      agent: '97,66,255',
      agentText: '#573be6',
      council: '34,197,94',
      councilText: '#126a33',
    },
    '#6142ff',
  ),
  build(
    't7a',
    'Spatial Light',
    'White liquid glass, yellow',
    false,
    ['Inter:wght@400;500;600;700'],
    {
      '--lm-bg': '#fbfaf4',
      '--lm-surface': '#ffffff',
      '--lm-surface-2': '#f4f1e2',
      '--lm-text': '#1b1a14',
      '--lm-muted': '#5c5a4c',
      '--lm-border': '#e6dca4',
      '--lm-accent': '#fad628',
      '--lm-accent-ink': '#1b1500',
      '--lm-accent-text': '#7a6000',
    },
    LIGHT_ITEMS,
    '#6142ff',
  ),
  build(
    't7b',
    'Spatial Dark',
    'Dark glass, purple',
    true,
    ['Inter:wght@400;500;600;700'],
    {
      '--lm-bg': '#120f1e',
      '--lm-surface': '#1d1932',
      '--lm-surface-2': '#28234a',
      '--lm-text': '#f3f0ff',
      '--lm-muted': '#c4bde6',
      '--lm-border': '#4c4290',
      '--lm-accent': '#6f52ff',
      '--lm-accent-ink': '#ffffff',
      '--lm-accent-text': '#b3a5ff',
    },
    DARK_ITEMS,
    '#7f66ff',
  ),
]

export const THEME_IDS: readonly ThemeId[] = THEMES.map((t) => t.id)

export function isThemeId(value: unknown): value is ThemeId {
  return (
    typeof value === 'string' &&
    (THEME_IDS as readonly string[]).includes(value)
  )
}

export function themeById(id: ThemeId): ThemeDef {
  return THEMES.find((t) => t.id === id) ?? THEMES[0]
}

/** The Google Fonts stylesheet address for one theme. */
export function fontsHref(def: ThemeDef): string {
  const families = def.fonts.map((f) => `family=${f}`).join('&')
  return `https://fonts.googleapis.com/css2?${families}&display=swap`
}

/**
 * Picks the theme to show: a saved theme, else the old Mode mapped (dark to
 * T5, light to T1), else the default.
 */
export function resolveSavedTheme(
  saved: string | null,
  legacyMode: string | null,
): ThemeId {
  if (isThemeId(saved)) return saved
  if (legacyMode === 'dark') return LEGACY_MODE_THEME.dark
  if (legacyMode === 'light') return LEGACY_MODE_THEME.light
  return DEFAULT_THEME
}

/** What the pre-paint script needs, keyed by theme id. */
export function prePaintThemes() {
  return {
    default: DEFAULT_THEME,
    legacy: LEGACY_MODE_THEME,
    themeKey: THEME_KEY,
    legacyKey: LEGACY_MODE_KEY,
    themes: Object.fromEntries(
      THEMES.map((t) => [
        t.id,
        { dark: t.dark, tokens: t.tokens, fonts: fontsHref(t) },
      ]),
    ),
  }
}
