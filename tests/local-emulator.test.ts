import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assertNoLiveFirebase } from '../scripts/practice-build-check.mjs'
import { resetTarget } from '../scripts/practice-reset'
import { practicePeople } from '../src/practice/people'

const root = resolve(import.meta.dirname, '..')
const read = (file: string) => readFileSync(resolve(root, file), 'utf8')

test('production never enables emulator or practice mode', () => {
  assert.doesNotMatch(
    read('.env.production'),
    /VITE_FIREBASE_EMULATOR|VITE_PRACTICE/,
  )
  assert.match(read('.env.emulator'), /^VITE_FIREBASE_EMULATOR=1$/m)
  assert.match(read('.env.emulator'), /^VITE_FIREBASE_PROJECT_ID=demo-/m)
  assert.match(read('.env.practice'), /^VITE_PRACTICE=1$/m)
  assert.match(
    read('.env.practice'),
    /^VITE_FIREBASE_PROJECT_ID=agentlemon-practice$/m,
  )
})

test('setup creates the practice people the site signs in, with ids the site accepts', () => {
  const setup = read('scripts/practice-setup.sh')
  for (const { id, name, email } of practicePeople) {
    assert.match(id, /^[A-Za-z0-9]+$/)
    assert.ok(setup.includes(`"${id}": ("${email}", "${name}"),`), id)
  }
})

test('practice reset refuses any other cloud project or mixed emulator transports', () => {
  const emulator = {
    FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  }
  assert.equal(resetTarget('agentlemon-practice', {}), 'practice')
  assert.equal(resetTarget('demo-agentlemon', emulator), 'emulator')
  for (const [project, env] of [
    ['agentforge-b10db', {}],
    ['agentforge-b10db', emulator],
    ['agentlemon-practice', emulator],
    ['demo-agentlemon', {}],
    [
      'demo-agentlemon',
      { FIREBASE_AUTH_EMULATOR_HOST: emulator.FIREBASE_AUTH_EMULATOR_HOST },
    ],
    ['', {}],
  ] as const) {
    assert.throws(() => resetTarget(project, env), /Reset requires/)
  }
})

test(
  'the production bundle contains neither the practice UI nor practice configuration',
  {
    skip: !existsSync(resolve(root, 'dist/index.html')),
  },
  () => {
    const files = readdirSync(resolve(root, 'dist'), {
      recursive: true,
      withFileTypes: true,
    })
    for (const file of files) {
      if (!file.isFile() || !/\.(?:m?js|html)$/.test(file.name)) continue
      assert.doesNotMatch(
        read(resolve(file.parentPath, file.name)),
        /agentlemon-practice|practice-config\.js|practice-member-one@example\.com|Practice version|Not available on the practice site/,
        file.name,
      )
    }
  },
)

test(
  'the practice bundle contains no live keys',
  {
    skip: !existsSync(resolve(root, 'dist-practice/index.html')),
  },
  () => {
    assertNoLiveFirebase(resolve(root, 'dist-practice'))
    assert.match(read('dist-practice/index.html'), /practice-config\.js/)
  },
)
