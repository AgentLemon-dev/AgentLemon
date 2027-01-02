import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assertNoLiveFirebase } from './practice-build-check.mjs'

const [directory, pr, sdkConfigFile] = process.argv.slice(2)
const site = 'agentlemon-practice'
const pull = Number(pr)
if (!Number.isSafeInteger(pull) || pull < 1)
  throw new Error('Missing practice pull request number.')

const { hosting } = JSON.parse(readFileSync('firebase.json', 'utf8'))
const main = hosting.find(({ site }) => site === 'agentlemon')
if (
  !main ||
  main.rewrites.some(({ destination }) => destination !== '/index.html')
)
  throw new Error(
    'Practice Hosting only supports static rewrites to index.html.',
  )
const headers = main.headers
  .map(({ source, headers }) => ({
    source,
    headers: headers.filter(
      ({ key }) =>
        !['cache-control', 'x-robots-tag'].includes(key.toLowerCase()),
    ),
  }))
  .filter(({ headers }) => headers.length)
headers.push({
  source: '**',
  headers: [
    { key: 'Cache-Control', value: 'no-store, max-age=0' },
    { key: 'X-Robots-Tag', value: 'noindex' },
  ],
})

const publicDirectory = join(directory, 'dist-practice')
const sdk = JSON.parse(readFileSync(sdkConfigFile, 'utf8'))
if (
  sdk.projectId !== site ||
  !/^1:\d+:web:[a-f0-9]+$/i.test(sdk.appId) ||
  !/^AIza[\w-]+$/.test(sdk.apiKey)
)
  throw new Error('Firebase did not return the practice web app settings.')

for (const file of ['sw.js', 'offline.html'])
  rmSync(join(publicDirectory, file), { force: true })
writeFileSync(
  join(publicDirectory, 'practice-config.js'),
  `window.practiceFirebase = ${JSON.stringify({ projectId: site, apiKey: sdk.apiKey, appId: sdk.appId })};\n` +
    `window.practiceRelease = ${JSON.stringify({ pull, deployedAt: new Date().toISOString() })};\n`,
)
assertNoLiveFirebase(publicDirectory)
writeFileSync(
  join(directory, 'firebase.json'),
  JSON.stringify({
    hosting: {
      site,
      public: 'dist-practice',
      rewrites: main.rewrites,
      headers,
    },
    firestore: { rules: 'firestore.rules', indexes: 'firestore.indexes.json' },
  }),
)
