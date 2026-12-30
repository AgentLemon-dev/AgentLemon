import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describeAuthError } from '../src/auth/authErrors'
import {
  AUTH_DEADLINE_MS,
  AuthDeadlineError,
  withAuthDeadline,
} from '../src/auth/authDeadline'

const ROOT = resolve(import.meta.dirname, '..')

test('known Firebase auth codes map to plain messages', () => {
  const err = (code: string) =>
    Object.assign(new Error('raw sdk text'), { code })
  assert.equal(
    describeAuthError(err('auth/invalid-credential'), 'sign-in'),
    'That email and password do not match an account.',
  )
  assert.match(
    describeAuthError(err('auth/email-already-in-use'), 'sign-up'),
    /already uses/,
  )
  assert.match(
    describeAuthError(err('auth/weak-password'), 'sign-up'),
    /at least 6/,
  )
  assert.match(
    describeAuthError(err('auth/operation-not-allowed'), 'google'),
    /not switched on/,
  )
})

test('unknown errors never leak SDK text', () => {
  const message = describeAuthError(
    new Error('Firebase: internal (auth/xyz).'),
    'reset',
  )
  assert.equal(message, 'Could not send the reset email. Try again.')
  assert.doesNotMatch(describeAuthError('boom', 'sign-in'), /boom/)
})

test('closing the Google window shows how the attempt ended', () => {
  assert.equal(
    describeAuthError({ code: 'auth/popup-closed-by-user' }, 'google'),
    'The Google window was closed before sign-in finished.',
  )
})

test('sign-in stops waiting for a stuck provider before 15 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const timedOut = assert.rejects(
    withAuthDeadline(() => new Promise(() => {})),
    AuthDeadlineError,
  )
  t.mock.timers.tick(AUTH_DEADLINE_MS)
  await timedOut
  assert.ok(AUTH_DEADLINE_MS < 15_000)
  assert.equal(await withAuthDeadline(async () => 'signed in'), 'signed in')
  const failure = new Error('provider failed')
  await assert.rejects(
    withAuthDeadline(async () => {
      throw failure
    }),
    failure,
  )
})

/**
 * README 7.2: no Firebase code may load for a signed-out visitor who never
 * opens the sign-in dialog. Walk every static import reachable from the entry
 * and fail if any of them is a Firebase package. Dynamic `import()` and
 * `import type` are allowed; they do not load at startup.
 */
/** Every file reachable from `entry` by static import, and any Firebase imports. */
function walkStartupGraph(entry = 'main.tsx') {
  const seen = new Set<string>()
  const offenders: string[] = []
  const staticImport =
    /^\s*import\s+(?!type\b)(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm

  function resolveLocal(spec: string, from: string): string | null {
    const base = spec.startsWith('@/')
      ? join(ROOT, 'src', spec.slice(2))
      : resolve(dirname(from), spec)
    for (const candidate of [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      join(base, 'index.ts'),
    ]) {
      if (existsSync(candidate) && candidate.match(/\.tsx?$/)) return candidate
    }
    return null
  }

  function visit(file: string) {
    if (seen.has(file)) return
    seen.add(file)
    const source = readFileSync(file, 'utf8')
    for (const [, spec] of source.matchAll(staticImport)) {
      if (spec.startsWith('.') || spec.startsWith('@/')) {
        const next = resolveLocal(spec, file)
        if (next) visit(next)
      } else if (
        spec === 'firebase' ||
        spec.startsWith('firebase/') ||
        spec.startsWith('@firebase/')
      ) {
        offenders.push(`${file.slice(ROOT.length + 1)} imports ${spec}`)
      }
    }
  }

  visit(join(ROOT, 'src', entry))
  return { seen, offenders }
}

test('the startup import graph contains no Firebase module', () => {
  const { seen, offenders } = walkStartupGraph()
  assert.ok(
    seen.has(join(ROOT, 'src', 'auth', 'AuthProvider.tsx')),
    'walker reached AuthProvider',
  )
  assert.deepEqual(offenders, [])
})

/** Pages a signed-out visitor browses, and the ones App.tsx preloads for them. */
test('browsing pages load no Firebase code until someone acts', () => {
  for (const page of [
    'AgentsPage',
    'SkillsPage',
    'CouncilsPage',
    'SkillPage',
    'CouncilPage',
    'CouncilMemberPage',
    'SearchPage',
  ]) {
    const { offenders } = walkStartupGraph(`pages/${page}.tsx`)
    assert.deepEqual(offenders, [], page)
  }
})

/**
 * P2-11: every page except the home page is a React.lazy chunk, so no
 * signed-in page, and not the account gate, ships in the startup bundle.
 */
test('no signed-in page module is statically reachable from the entry', () => {
  const { seen } = walkStartupGraph()
  const rel = [...seen].map((file) =>
    file.slice(ROOT.length + 1).replaceAll('\\', '/'),
  )
  assert.ok(rel.includes('src/pages/HomePage.tsx'), 'walker reached HomePage')
  assert.ok(rel.includes('src/router/Router.tsx'), 'walker reached the router')
  const pages = rel.filter(
    (file) =>
      file.startsWith('src/pages/') && file !== 'src/pages/HomePage.tsx',
  )
  assert.deepEqual(pages, [])
  for (const gated of [
    'src/components/RequireAccount.tsx',
    'src/services/agents.ts',
  ]) {
    assert.ok(!rel.includes(gated), `${gated} is in the startup graph`)
  }
})

/**
 * The home page: the hero and the card styles are in the startup bundle, but
 * the helix canvas, the loader with its schemas, and the demo form (which
 * reaches Firestore) load only through dynamic import(). three.js is gone for
 * good.
 */
test('the helix and the lazy home pieces are not statically reachable from the entry', () => {
  const { seen } = walkStartupGraph()
  const rel = [...seen].map((file) =>
    file.slice(ROOT.length + 1).replaceAll('\\', '/'),
  )
  assert.ok(rel.includes('src/components/Hero.tsx'), 'reached Hero')
  for (const lazy of [
    'src/components/home/HelixScene.tsx',
    'src/components/RequestDemo.tsx',
    'src/lib/homeData.ts',
  ]) {
    assert.ok(!rel.includes(lazy), `${lazy} is in the startup graph`)
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.dependencies.three, undefined)
  assert.equal(pkg.devDependencies['@types/three'], undefined)
})
