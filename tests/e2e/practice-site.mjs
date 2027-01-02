import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { deleteApp, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { resetPractice } from '../../scripts/practice-reset.ts'
import { practicePeople } from '../../src/practice/people.ts'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const project = 'demo-agentlemon'
const origin = 'http://127.0.0.1:4176'
const hostEnv = {
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
}

async function waitFor(check) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await check()) return
    await delay(250)
  }
  assert.fail('Timed out waiting for the practice site.')
}

test('each practice reset restores the sample data and all six browser sign-ins', async (t) => {
  // This test is run by the browser suite only after it has verified it can
  // clear both local demo emulators.
  for (const [name, value] of Object.entries(hostEnv))
    assert.equal(process.env[name], value)
  const app = initializeApp({ projectId: project }, 'practice-browser')
  t.after(() => deleteApp(app))
  const db = getFirestore(app)
  const auth = getAuth(app)
  const key = randomBytes(32).toString('hex')
  const server = spawn(
    process.execPath,
    [
      'node_modules/vite/bin/vite.js',
      '--mode',
      'emulator',
      '--host',
      '127.0.0.1',
      '--port',
      '4176',
      '--strictPort',
    ],
    {
      stdio: 'ignore',
      env: { ...process.env, VITE_PRACTICE: '1', VITE_FIREBASE_EMULATOR: '1' },
    },
  )
  t.after(() => server.kill())
  await waitFor(
    async () =>
      server.exitCode === null && (await fetch(origin).catch(() => null))?.ok,
  )
  const browser = await chromium.launch()
  t.after(() => browser.close())

  for (const width of [1440, 375]) {
    const extra = await auth.createUser({ email: 'practice-extra@example.com' })
    const orphan = db.doc('practice_scratch/missing_parent/children/example')
    await orphan.set({ text: 'Remove this made-up record.' })
    await resetPractice(project, key)
    assert.equal((await auth.listUsers()).users.length, practicePeople.length)
    await assert.rejects(auth.getUser(extra.uid), {
      code: 'auth/user-not-found',
    })
    assert.equal((await orphan.get()).exists, false)
    assert.equal(
      (await db.doc('chat_rooms/practice-room/messages/message-1').get())
        .exists,
      true,
    )
    assert.equal(
      (await db.doc('agents/practice-awaiting-review').get()).get(
        'review_status',
      ),
      'pending',
    )

    for (const person of practicePeople) {
      const isNew = person.handle === 'practice-brand-new'
      const profile = db.doc(`users/${person.id}`)
      if (isNew) {
        const handle = 'practice-throwaway'
        const batch = db.batch()
        batch.set(profile, {
          handle,
          display_name: 'Throwaway',
          avatar_url: null,
          created_at: new Date(),
        })
        batch.set(db.doc(`handles/${handle}`), { uid: person.id })
        await batch.commit()
      }
      const context = await browser.newContext({
        viewport: { width, height: 900 },
      })
      try {
        await context.addInitScript(() =>
          localStorage.setItem('agentlemon.firstVisit.seen', '1'),
        )
        const page = await context.newPage()
        await page.goto(`${origin}/practice`)
        await page
          .getByText('Open your private practice link for one-click sign-in.')
          .waitFor()
        await page.goto(`${origin}/practice#${key}`)
        const button = page.getByRole('button', {
          name: person.name,
          exact: true,
        })
        await button.waitFor()
        assert.equal(new URL(page.url()).hash, '')
        const response = page.waitForResponse(
          (result) =>
            result.url().startsWith('http://127.0.0.1:9099/') &&
            result.url().includes('accounts:signInWithPassword'),
        )
        await button.click()
        const result = await response
        assert.ok(result.ok(), `Could not sign in as ${person.name}`)
        assert.equal((await result.json()).localId, person.id)
        assert.ok(
          !result.request().postData().includes(key),
          'The private fragment stays in the browser.',
        )
        if (person.handle === 'practice-member-one') {
          await page.getByText(`Signed in as ${person.name}.`).first().waitFor()
          await page.goto(`${origin}/u/practice-member-two`)
          await page
            .getByRole('button', { name: /^(Following|Friends)/ })
            .first()
            .waitFor()
        }
        if (isNew) {
          await waitFor(async () => !(await profile.get()).exists)
          assert.equal(
            (await db.doc('handles/practice-throwaway').get()).exists,
            false,
          )
          await waitFor(async () =>
            Boolean(
              (await db.doc(`test_accounts/${person.email}`).get()).get(
                'wiped_at',
              ),
            ),
          )
        }
      } finally {
        await context.close()
      }
    }
  }
})
