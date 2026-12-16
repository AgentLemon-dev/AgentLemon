import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DEFAULT_THEME,
  LEGACY_MODE_KEY,
  THEMES,
  THEME_IDS,
  THEME_KEY,
  prePaintThemes,
  resolveSavedTheme,
  themeById,
} from '../src/theme/themes'
import {
  clearOldAppearance,
  loadTheme,
  saveTheme,
  type StorageLike,
} from '../src/theme/themeStorage'

const root = join(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  }
}

type Rgb = [number, number, number]
const hex = (value: string): Rgb => {
  const m = /^#([0-9a-f]{6})$/i.exec(value)
  assert.ok(m, `not a #rrggbb color: ${value}`)
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const luminance = ([r, g, b]: Rgb) => {
  const f = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(hex(a)), luminance(hex(b))].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('there are eight themes with unique ids and the default is T1', () => {
  assert.deepEqual(THEME_IDS, [
    't1',
    't2',
    't3',
    't4',
    't5',
    't6',
    't7a',
    't7b',
  ])
  assert.equal(new Set(THEME_IDS).size, 8)
  assert.equal(DEFAULT_THEME, 't1')
})

test('every theme sets the full token set', () => {
  const keys = Object.keys(themeById('t1').tokens).sort()
  for (const theme of THEMES) {
    assert.deepEqual(Object.keys(theme.tokens).sort(), keys, theme.id)
    for (const key of [
      '--lm-skill',
      '--lm-agent',
      '--lm-council',
      '--lm-dot-agent',
      '--lm-dot-skill-rim',
    ])
      assert.ok(theme.tokens[key], `${theme.id} ${key}`)
  }
})

test('text, muted text and links are readable (AA) on every surface', () => {
  for (const theme of THEMES) {
    const t = theme.tokens
    for (const surface of ['--lm-bg', '--lm-surface', '--lm-surface-2']) {
      assert.ok(
        contrast(t['--lm-text'], t[surface]) >= 7,
        `${theme.id} text on ${surface}`,
      )
      assert.ok(
        contrast(t['--lm-muted'], t[surface]) >= 4.5,
        `${theme.id} muted on ${surface}`,
      )
      assert.ok(
        contrast(t['--lm-accent-text'], t[surface]) >= 4.5,
        `${theme.id} accent text on ${surface}`,
      )
      for (const status of [
        '--lm-success-text',
        '--lm-danger-text',
        '--lm-warning-text',
      ])
        assert.ok(
          contrast(t[status], t[surface]) >= 4.5,
          `${theme.id} ${status} on ${surface}`,
        )
    }
    assert.ok(
      contrast(t['--lm-accent-ink'], t['--lm-accent']) >= 4.5,
      `${theme.id} button text`,
    )
  }
})

test('the helix skill, agent and council words are readable on the page', () => {
  for (const theme of THEMES) {
    for (const word of ['skillText', 'agentText', 'councilText'] as const)
      assert.ok(
        contrast(theme.items[word], theme.tokens['--lm-bg']) >= 3,
        `${theme.id} ${word}`,
      )
  }
})

test('each dark theme is dark and each light theme is light', () => {
  for (const theme of THEMES) {
    const bg = luminance(hex(theme.tokens['--lm-bg']))
    assert.equal(bg < 0.18, theme.dark, theme.id)
  }
})

test('item colors follow the owner picks', () => {
  assert.equal(themeById('t1').items.skillText, '#0f6cbd')
  assert.equal(themeById('t1').items.agentText, '#c4314b')
  // T2 keeps the yellow and purple.
  assert.equal(themeById('t2').items.skill, '250,214,40')
  assert.equal(themeById('t2').items.agent, '97,66,255')
  // T5's agents match its lighter purple accent.
  assert.equal(
    themeById('t5').tokens['--lm-dot-agent'],
    themeById('t5').tokens['--lm-accent'],
  )
  // T6's skill dots use the same lemon as its buttons.
  assert.equal(themeById('t6').tokens['--lm-accent'], '#fad628')
  assert.equal(themeById('t6').tokens['--lm-skill'], 'rgb(250 214 40)')
  // T7b is purple-led.
  assert.equal(themeById('t7b').tokens['--lm-accent'], '#6f52ff')
})

test('the lemon logo stays lemon under every theme', () => {
  for (const theme of THEMES)
    assert.equal(theme.tokens['--lm-lemon'], '#fad628')
})

test('the first-paint defaults in tokens.css are T1', () => {
  const css = read('src/theme/tokens.css')
  for (const [name, value] of Object.entries(themeById('t1').tokens))
    assert.match(
      css,
      new RegExp(`${name}: ${value.replace(/[()]/g, '\\$&')};`),
      name,
    )
})

test('a saved theme wins; old Mode choices migrate; else the default', () => {
  assert.equal(resolveSavedTheme('t7a', 'dark'), 't7a')
  assert.equal(resolveSavedTheme(null, 'dark'), 't5')
  assert.equal(resolveSavedTheme(null, 'light'), 't1')
  assert.equal(resolveSavedTheme(null, null), 't1')
  assert.equal(resolveSavedTheme('nope', null), 't1')
  assert.equal(resolveSavedTheme('nope', 'dark'), 't5')
})

test('loading and saving go through agentlemon.theme', () => {
  const storage = memoryStorage()
  assert.equal(loadTheme(storage), 't1')
  storage.setItem(LEGACY_MODE_KEY, 'dark')
  assert.equal(loadTheme(storage), 't5')
  saveTheme(storage, 't3')
  assert.equal(storage.data.get(THEME_KEY), 't3')
  assert.equal(loadTheme(storage), 't3')
  saveTheme(storage, 'bad' as never)
  assert.equal(storage.data.get(THEME_KEY), 't3')
  assert.equal(loadTheme(null), 't1')
})

test('choosing a theme clears the keys the retired pickers wrote', () => {
  const storage = memoryStorage()
  for (const key of [
    LEGACY_MODE_KEY,
    'agentlemon.appearance.accent',
    'agentlemon.appearance.customBg.dark',
    'agentlemon.appearance.cache',
    'agentlemon.appearance.mapCache',
  ])
    storage.setItem(key, 'x')
  storage.setItem(THEME_KEY, 't2')
  clearOldAppearance(storage)
  assert.deepEqual([...storage.data.keys()], [THEME_KEY])
})

test('the pre-paint data covers every theme and the script reads it', () => {
  const data = prePaintThemes()
  assert.equal(data.default, 't1')
  assert.deepEqual(Object.keys(data.themes), [...THEME_IDS])
  assert.deepEqual(data.legacy, { light: 't1', dark: 't5' })
  for (const [id, entry] of Object.entries(data.themes)) {
    assert.ok(entry.tokens['--lm-bg'], id)
    assert.match(
      entry.fonts,
      /^https:\/\/fonts\.googleapis\.com\/css2\?family=/,
    )
  }
  const html = read('index.html')
  assert.match(html, /\/\*__APPEARANCE_THEMES__\*\/ null/)
  assert.match(html, /root\.dataset\.theme = id/)
  // It reads the saved theme but never writes anything.
  assert.doesNotMatch(html, /setItem/)
})

test('the square rule covers every element under every theme', () => {
  const css = read('src/theme/themes.css')
  assert.match(
    css,
    /html\[data-theme\] \*,\s*html\[data-theme\] \*::before,\s*html\[data-theme\] \*::after\s*\{\s*border-radius: 0 !important;/,
  )
  for (const id of THEME_IDS)
    assert.match(css, new RegExp(`html\\[data-theme=["']${id}["']\\]`), id)
})

test('Settings offers only the theme: no Mode, background or accent pickers', () => {
  const page = read('src/pages/SettingsPage.tsx')
  assert.match(page, /ThemePicker/)
  assert.doesNotMatch(page, /AppearanceControls/)
  const picker = read('src/components/appearance/ThemePicker.tsx')
  assert.match(picker, /role="radiogroup"/)
  assert.doesNotMatch(picker, /\bMode\b|\bAccent\b|setBackground|setAccent/)
  for (const theme of THEMES) assert.ok(picker.includes(theme.id), theme.id)
})

test('the skill dot and stack kind marks use the theme colors', () => {
  assert.match(
    read('src/components/home/HomeCard.tsx'),
    /bg-\[var\(--lm-skill\)\]/,
  )
  const stacks = read('src/theme/stacks.css')
  assert.match(stacks, /--st-kind-skill: var\(--lm-skill\)/)
  assert.match(stacks, /--st-kind-agent: var\(--lm-agent\)/)
})
