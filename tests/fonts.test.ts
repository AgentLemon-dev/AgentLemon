import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { THEMES, fontsHref } from '../src/theme/themes'

const root = resolve(import.meta.dirname, '..')
const fontDir = join(root, 'public/assets/fonts/v1')
const read = (path: string) => readFileSync(join(root, path), 'utf8')

/** Hosts that serve web fonts. Our pages must not contact any of them. */
const FONT_HOSTS =
  /fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit\.net|fonts\.bunny\.net|api\.fontshare\.com|rsms\.me/

const stylesheets = readdirSync(fontDir).filter((f) => f.endsWith('.css'))

/** The weights a stylesheet offers for each family. */
function weights(file: string) {
  const found: Record<string, string[]> = {}
  const css = readFileSync(join(fontDir, file), 'utf8')
  for (const [, face] of css.matchAll(/@font-face \{([^}]*)\}/g)) {
    const family = /font-family: '([^']+)'/.exec(face)?.[1] ?? ''
    const weight = /font-weight: (\d+)/.exec(face)?.[1] ?? ''
    const list = (found[family] ??= [])
    if (!list.includes(weight)) list.push(weight)
  }
  return found
}

test('no page source mentions an external font host', () => {
  const sources = readdirSync(join(root, 'src'), {
    recursive: true,
    encoding: 'utf8',
  }).filter((f) => /\.(tsx?|css)$/.test(f))
  assert.ok(sources.length > 100)
  for (const file of ['index.html', ...sources.map((f) => join('src', f))])
    assert.doesNotMatch(read(file), FONT_HOSTS, file)
})

test('every font link points to a stylesheet we ship', () => {
  const links = [
    ...THEMES.map(fontsHref),
    ...[
      read('index.html'),
      read('src/components/profile/ProfileHero.tsx'),
    ].flatMap((text) => text.match(/\/assets\/fonts\/[\w./-]+\.css/g) ?? []),
  ]
  assert.equal(links.length, THEMES.length + 2)
  for (const link of links)
    assert.ok(existsSync(join(root, 'public', link)), link)
})

test('font stylesheets use only local WOFF2 files, and every file is used', () => {
  const used = new Set<string>()
  for (const file of stylesheets) {
    const css = readFileSync(join(fontDir, file), 'utf8')
    const urls = [...css.matchAll(/url\(([^)]*)\)/g)].map((m) => m[1])
    assert.ok(urls.length > 0, file)
    for (const url of urls) {
      const name = /^'\.\/([\w-]+\.woff2)'$/.exec(url)?.[1]
      assert.ok(name, `${file}: ${url}`)
      const bytes = readFileSync(join(fontDir, name))
      assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2', name)
      used.add(name)
    }
  }
  const shipped = readdirSync(fontDir).filter((f) => f.endsWith('.woff2'))
  assert.deepEqual([...used].sort(), shipped.sort())
})

test('each stylesheet keeps its fonts and weights', () => {
  const inter = { Inter: ['400', '500', '600', '700'] }
  const space = { 'Space Mono': ['400', '700'] }
  assert.deepEqual(
    Object.fromEntries(stylesheets.map((f) => [f, weights(f)])),
    {
      'dm-sans.css': { 'DM Sans': ['400', '500', '600', '700'] },
      'ibm-plex-sans.css': { 'IBM Plex Sans': ['400', '500', '600', '700'] },
      'inter-space-mono.css': { ...inter, ...space },
      'inter.css': inter,
      'jetbrains-mono.css': { 'JetBrains Mono': ['400', '600', '700'] },
      'nunito.css': { Nunito: ['400', '600', '800'] },
      'paper.css': {
        Lora: ['400', '600', '700'],
        'IBM Plex Sans': ['400', '500', '600'],
        ...space,
      },
      'patrick-hand.css': { 'Patrick Hand': ['400'] },
    },
  )
})

test('every font ships with its license', () => {
  const families = new Set(stylesheets.flatMap((f) => Object.keys(weights(f))))
  assert.equal(families.size, 8)
  for (const family of families) {
    const name = family.toLowerCase().replaceAll(' ', '-')
    const text = readFileSync(join(fontDir, 'licenses', `${name}.txt`), 'utf8')
    assert.match(text, /SIL Open Font License, Version 1\.1/i, family)
  }
})
