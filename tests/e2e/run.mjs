// Runs the browser tests one file at a time on a practice copy of the site.
// Every file in this folder runs unless it is listed in SKIP, so a new test is
// picked up without editing anything. Start it inside the emulators, after
// `npm run build:emulator`:
//   npm run test:e2e                      every file
//   E2E_FILES=save-once,follows npm run test:e2e   only the files named
//   E2E_SHARD=2/4 npm run test:e2e        the second quarter, as CI does
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readdirSync } from 'node:fs'

const SKIP = {
  'run.mjs': 'this runner',
  'signedIn.mjs': 'helper',
  'pictureFixture.mjs': 'helper',
  'picturePresets.mjs': 'helper',
  'pictures.mjs': 'has its own workflow, picture-browser.yml',
  'pictures-real.mjs': 'needs the dev server on port 5173, run by hand',
  'google-sign-in.mjs': 'needs Google servers, not yet repaired',
  'phone-auth.mjs': 'needs Google sign-in pages, not yet repaired',
  'cookie-bar.mjs': 'needs a build with an analytics id',
}
const HOST = '127.0.0.1'
const preview = `http://${HOST}:4173`
const project = 'demo-agentlemon'

const named = (process.env.E2E_FILES || '')
  .split(',')
  .filter(Boolean)
  .map((name) => `${name}.mjs`)
let files = readdirSync('tests/e2e')
  .filter((file) => file.endsWith('.mjs') && !SKIP[file])
  .sort()
if (named.length) files = named
const [shard, shards] = (process.env.E2E_SHARD || '1/1').split('/').map(Number)
files = files.filter((_, index) => index % shards === shard - 1)

const server = spawn(
  process.execPath,
  [
    'node_modules/vite/bin/vite.js',
    'preview',
    '--host',
    HOST,
    '--port',
    '4173',
    '--strictPort',
  ],
  { stdio: 'ignore' },
)

async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (server.exitCode !== null) break
    try {
      if ((await fetch(preview)).ok) return
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`The preview did not start on ${preview}`)
}

/** Each file starts with no accounts and an empty database. */
async function empty() {
  for (const url of [
    `http://${HOST}:9099/emulator/v1/projects/${project}/accounts`,
    `http://${HOST}:8080/emulator/v1/projects/${project}/databases/(default)/documents`,
  ]) {
    // A connection left over from the last file may already be closed.
    const response = await fetch(url, {
      method: 'DELETE',
      headers: { connection: 'close' },
    })
    if (!response.ok) throw new Error(`Could not empty ${url}`)
  }
}

async function run(file) {
  await empty()
  const started = Date.now()
  const child = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      '--test',
      '--test-timeout=180000',
      '--test-reporter=spec',
      `tests/e2e/${file}`,
    ],
    {
      stdio: 'inherit',
      timeout: 600_000,
      env: { ...process.env, METADATA_SERVER_DETECTION: 'none' },
    },
  )
  const [status] = await once(child, 'exit')
  return {
    passed: status === 0,
    seconds: Math.round((Date.now() - started) / 1000),
  }
}

const results = []
try {
  await waitForServer()
  for (const file of files) {
    console.log(`\n=== ${file}`)
    let result = await run(file)
    // One more try, so a slow machine does not turn a change red. A real
    // break fails both times. A second-try pass is named in the summary.
    if (!result.passed) {
      console.log(`\n=== ${file} failed, trying once more`)
      const again = await run(file)
      result = { ...again, retried: true }
    }
    results.push({ file, ...result })
  }
} finally {
  server.kill()
}

console.log('\nBrowser tests')
for (const { file, passed, retried, seconds } of results) {
  const verdict = !passed ? 'FAILED' : retried ? 'passed on 2nd try' : 'passed'
  console.log(`  ${file}: ${verdict} (${seconds}s)`)
  if (passed && retried && process.env.GITHUB_ACTIONS)
    console.log(`::warning::${file} failed once and then passed`)
  if (!passed && process.env.GITHUB_ACTIONS)
    console.log(`::error::Browser test failed: ${file}`)
}
process.exit(results.length && results.every((r) => r.passed) ? 0 : 1)
