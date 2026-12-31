import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// The whole Agents list went blank on phones: Reveal waited for 5% of it to be
// on screen, and 5% of a very tall list never fits. tests/e2e/tall-reveal.mjs
// shows it in a browser; this keeps the fix from being dropped in `npm test`.
test('a very tall page section can still fade in', async () => {
  const source = await readFile('src/components/Reveal.tsx', 'utf8')
  assert.match(source, /threshold: 0 \}/)
})
