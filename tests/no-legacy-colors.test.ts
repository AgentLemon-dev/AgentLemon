import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const source = join(import.meta.dirname, '..', 'src')

const palettes =
  'slate|gray|zinc|neutral|stone|navy|teal|amber|indigo|emerald|rose|red|green|sky|blue|white|black|purple|violet|yellow|orange|lime|cyan|fuchsia|pink|taupe|mauve|mist|olive'
const utilities =
  'bg|text|border|divide|ring|outline|placeholder|from|via|to|fill|stroke|shadow|caret|accent|decoration'
const paletteClass = new RegExp(
  String.raw`(?<![\w-])(?:${utilities})(?:-[a-z]+)*-(?:${palettes})(?:-\d{2,3})?(?=[/\s'"\`\]:;{}),]|$)`,
  'g',
)
const rawColor =
  /(?<![\w-])#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})(?![\w-])|\brgba?\(/gi

test('site styles use semantic theme colors', () => {
  const failures: string[] = []
  for (const entry of readdirSync(source, { recursive: true })) {
    const path = entry.replaceAll('\\', '/')
    if (!/\.(tsx|css)$/.test(path) || path.startsWith('theme/')) continue
    // The helix canvas draws the original fixed-color illustration.
    if (path === 'components/home/HelixScene.tsx') continue
    // The theme tiles are small fixed illustrations of each theme.
    if (path === 'components/appearance/ThemePicker.tsx') continue

    let content = readFileSync(join(source, entry), 'utf8')
    // Only the four official SVG fills inside GoogleMark are exempt.
    if (path === 'components/auth/SignInDialog.tsx')
      content = content.replace(
        /function GoogleMark\(\) \{[\s\S]*?\n\}/,
        (mark) =>
          mark.replace(/fill="(?:#FFC107|#FF3D00|#4CAF50|#1976D2)"/g, ''),
      )
    // Only the per-framework color table may use fixed colors.
    if (path === 'components/ui.tsx')
      content = content.replace(
        /const FRAMEWORK_STYLES: [^\n]+ \{[\s\S]*?\n\}/,
        '',
      )

    for (const [line, text] of content.split(/\r?\n/).entries()) {
      for (const match of [
        ...text.matchAll(paletteClass),
        ...text.matchAll(rawColor),
      ])
        failures.push(path + ':' + (line + 1) + ' ' + match[0])
    }
  }
  assert.deepEqual(failures, [])
})
