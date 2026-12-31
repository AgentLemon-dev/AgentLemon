import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

/**
 * The site calls itself AgentLemon. "Agent Lemon LLC" is the company's legal
 * name, and the Terms and Privacy text is left as agreed: changing either one
 * asks every member to accept again.
 */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? sources(path) : [path]
  })
}

test('site messages spell AgentLemon as one word', () => {
  const wrong = sources('src')
    .filter(
      (path) => !path.startsWith(join('src', 'components', 'legal', 'text')),
    )
    .filter((path) => /Agent\s+Lemon(?! LLC)/.test(readFileSync(path, 'utf8')))
  assert.deepEqual(wrong, [])
})
