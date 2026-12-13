import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory()
      ? files(path)
      : /\.(ts|tsx)$/.test(name)
        ? [path]
        : []
  })
}

test('the site never shows the old public connector address', () => {
  for (const file of files('src')) {
    if (file.endsWith('lib/mcpConfig.ts')) continue
    const text = readFileSync(file, 'utf8')
    assert.ok(!text.includes('MCP_CONNECTOR_URL'), file)
    assert.ok(!/workers\.dev\/mcp\b/.test(text), file)
    assert.ok(!/No authentication|No sign in/.test(text), file)
  }
})
