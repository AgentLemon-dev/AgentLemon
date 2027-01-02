// Emulator-only browser tests for copying shared stacks with pending items.
// Set AGENTLEMON_SHOTS=<dir> to capture 1440/375 light/dark screenshots in all three views.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import { termsSaved } from './signedIn.mjs'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'
const shots = process.env.AGENTLEMON_SHOTS
assert.equal(new URL(preview).hostname, '127.0.0.1')
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')

const app = initializeApp({ projectId: 'demo-agentlemon' })
const accounts = getAuth(app)
const db = getFirestore(app)
const password = 'a-practice-password'
const at = '2026-12-12T00:00:00.000Z'

const verifiedCatalogId = 'binomial-option-pricing'
const sampleSkill = JSON.parse(
  await readFile(
    new URL(
      `../../public/skills/${verifiedCatalogId}/1.0.1.json`,
      import.meta.url,
    ),
    'utf8',
  ),
)

async function person(handle, name) {
  const email = `${handle}@example.com`
  const { uid } = await accounts.createUser({
    email,
    password,
    emailVerified: true,
  })
  await db.doc(`users/${uid}`).set({
    handle,
    display_name: name,
    avatar_url: null,
    created_at: FieldValue.serverTimestamp(),
  })
  await db.doc(`handles/${handle}`).set({ uid })
  return { uid, handle, email, name }
}

async function seedSkill(
  owner,
  id,
  name,
  {
    visibility = 'public',
    review_status = 'approved',
    version = '1.0.0',
    description = sampleSkill.description,
  } = {},
) {
  await db.doc(`skills/${id}`).set({
    ...sampleSkill,
    id,
    name: id,
    title: name,
    version,
    description,
    files: sampleSkill.files.map((f) => ({
      ...f,
      content: f.content.replace(
        'name: binomial-option-pricing',
        `name: ${id}`,
      ),
    })),
    visibility,
    review_status,
    owner_uid: owner.uid,
    author: {
      uid: owner.uid,
      handle: owner.handle,
      name: owner.name,
      verified: false,
    },
    stats: { thumbs_up: 0, thumbs_down: 0, views: 0, updated_at: at },
  })
}

async function acceptTerms(uid) {
  await db.doc(`users/${uid}/private/terms_agreement`).set({
    terms_schema_version: 1,
    version: '2026-12-30',
    agreed_at: FieldValue.serverTimestamp(),
  })
}

async function signInOnProfile(page, email, handle) {
  await page.addInitScript(() => {
    localStorage.setItem('agentlemon.firstVisit.seen', '1')
    localStorage.setItem('agentlemon.cookieConsent', 'rejected')
  })
  await page.goto(`${preview}/u/${handle}`)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('dialog').getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
}

async function aiAppVisibleKeys(uid) {
  const [stacksSnap, skillsSnap] = await Promise.all([
    db.doc(`users/${uid}/private/stacks`).get(),
    db.collection('skills').where('owner_uid', '==', uid).get(),
  ])
  const placements = stacksSnap.exists
    ? (stacksSnap.data().placements ?? {})
    : {}
  const ownedSkills = skillsSnap.docs.map((d) => ({
    id: d.id,
    title: d.data().title,
    version: d.data().version,
    description: d.data().description,
  }))
  return {
    placedKeys: Object.keys(placements),
    ownedSkills,
  }
}

const launch = () =>
  chromium.launch({
    executablePath: process.env.AGENTLEMON_CHROMIUM,
    channel: process.env.CHROME_CHANNEL,
  })

test('copying shared stacks handles verified, edited, pending->pass/fail/pulled, failed reads, and two tabs', async () => {
  const owner = await person('stack-owner', 'Stack Owner')
  await seedSkill(owner, verifiedCatalogId, 'Binomial Option Pricing', {
    version: '9.9.9',
    description: 'UNVERIFIED LIVE EDIT TEXT',
  })
  await seedSkill(owner, 'pending-pass-skill', 'Pending Pass Skill')
  // Verified, but its published file is missing: the live text must not be used.
  await seedSkill(owner, 'unpublished-text-skill', 'Unpublished Text Skill')
  await seedSkill(owner, 'pending-fail-skill', 'Movie Vibe Picker')
  await seedSkill(owner, 'pending-pulled-skill', 'Pulled Skill')
  await seedSkill(owner, 'never-public-skill', 'Never Public Skill', {
    visibility: 'public',
    review_status: 'pending',
  })

  await db.doc(`profile_stacks/${owner.uid}`).set({
    updated_at: FieldValue.serverTimestamp(),
    stacks: [
      {
        id: 'work:cVerifiedOnly',
        name: 'All verified',
        app: 'other',
        color: 'teal',
        items: [`skill:${verifiedCatalogId}`],
      },
      {
        id: 'work:cMixed',
        name: 'Exam prep',
        app: 'other',
        color: 'teal',
        items: [
          `skill:${verifiedCatalogId}`,
          'skill:pending-pass-skill',
          'skill:pending-fail-skill',
          'skill:pending-pulled-skill',
          'skill:never-public-skill',
          'skill:unpublished-text-skill',
        ],
        pending: ['skill:never-public-skill'],
      },
    ],
  })

  // Control /verification.json dynamically per scenario.
  let verificationState = {
    v: [`skill_${verifiedCatalogId}`],
    u: [],
  }
  let failVerificationFetch = false

  const browser = await launch()
  try {
    // 1. All verified (plus edited-after-verified check: must copy verified 1.0.1, not unverified 9.9.9)
    const visitor1 = await person('visitor-one', 'Visitor One')
    await acceptTerms(visitor1.uid)
    const context1 = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    })
    await context1.route('**/verification.json', async (route) => {
      if (failVerificationFetch) {
        await route.fulfill({ status: 500, body: 'error' })
        return
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(verificationState),
      })
    })

    // The next catalog build publishes the item that passes.
    await context1.route('**/skills.json', async (route) => {
      const index = await (await route.fetch()).json()
      const source = index.skills.find((s) => s.id === verifiedCatalogId)
      index.skills.push({
        ...source,
        id: 'pending-pass-skill',
        name: 'pending-pass-skill',
        version: '1.0.1',
        files: source.files,
        author: { ...source.author, uid: owner.uid, handle: owner.handle },
      })
      await route.fulfill({ json: index })
    })
    await context1.route('**/skills/pending-pass-skill/**', async (route) => {
      await route.fulfill({
        json: {
          ...sampleSkill,
          id: 'pending-pass-skill',
          name: 'pending-pass-skill',
          author: {
            ...sampleSkill.author,
            uid: owner.uid,
            handle: owner.handle,
          },
          files: sampleSkill.files.map((f) => ({
            ...f,
            content: f.content.replace(
              'name: binomial-option-pricing',
              'name: pending-pass-skill',
            ),
          })),
        },
      })
    })

    const page1 = await context1.newPage()
    page1.on('console', (msg) => {
      if (msg.type() === 'error') console.error('[page1]', msg.text())
    })
    page1.on('pageerror', (err) => console.error('[page1 pageerror]', err))
    await signInOnProfile(page1, visitor1.email, owner.handle)
    await page1.getByRole('tab', { name: /Stacks/ }).click()
    await page1.getByRole('heading', { name: 'All verified' }).waitFor()

    const allVerifiedSection = page1.locator('section', {
      has: page1.getByRole('heading', { name: 'All verified' }),
    })
    await allVerifiedSection
      .getByRole('button', { name: 'Copy to my stacks' })
      .click()
    await allVerifiedSection
      .getByText('Copied as All verified. 1 item is ready.')
      .waitFor()

    // Verify AI app sees the verified static version (1.0.1), NOT the unverified live edit (9.9.9).
    const ai1 = await aiAppVisibleKeys(visitor1.uid)
    assert.equal(ai1.ownedSkills.length, 1)
    assert.equal(ai1.ownedSkills[0].version, '1.0.1')
    assert.notEqual(ai1.ownedSkills[0].description, 'UNVERIFIED LIVE EDIT TEXT')

    // 2. Copy mixed stack (1 verified, 4 waiting: pending-pass, pending-fail, pending-pulled, never-public)
    const mixedSection = page1.locator('section', {
      has: page1.getByRole('heading', { name: 'Exam prep' }),
    })
    await mixedSection
      .getByRole('button', { name: 'Copy to my stacks' })
      .click()
    await mixedSection
      .getByText(
        'Copied as Exam prep. 1 item is ready and 5 are waiting for their check.',
      )
      .waitFor()

    // Check AI app: still has ONLY the verified copies, NEVER any pending/waiting item.
    const aiBeforeSettle = await aiAppVisibleKeys(visitor1.uid)
    assert.equal(aiBeforeSettle.ownedSkills.length, 2)
    assert.ok(
      aiBeforeSettle.ownedSkills.every((s) =>
        s.id.startsWith(verifiedCatalogId),
      ),
    )

    // 3. Failed status read (/verification.json returns 500): waiting items stay waiting!
    failVerificationFetch = true
    await page1.goto(`${preview}/stacks?layout=board`)
    await page1.getByText('Pending Pass Skill').waitFor()
    await page1.getByText('never-public-skill').waitFor()

    // Capture screenshots with a waiting item in all three views, 1440 & 375, light & dark.
    if (shots) {
      await mkdir(shots, { recursive: true })
      for (const [vpName, vp] of [
        ['1440', { width: 1440, height: 900 }],
        ['375', { width: 375, height: 812 }],
      ]) {
        await page1.setViewportSize(vp)
        for (const themeId of ['warm-paper', 'midnight-lemon']) {
          await page1.evaluate((id) => {
            localStorage.setItem('agentlemon.theme', id)
          }, themeId)
          await page1.goto(`${preview}/stacks?layout=board`)
          await page1.getByRole('heading', { name: 'Stacks' }).waitFor()
          await page1.getByText('Pending Pass Skill').waitFor()
          await page1.waitForTimeout(200)
          await page1.screenshot({
            path: `${shots}/waiting-board-${vpName}-${themeId === 'warm-paper' ? 'light' : 'dark'}.png`,
          })
          for (const [view, label] of [
            ['map', 'Map'],
            ['constellation', 'Constellation'],
          ]) {
            await page1
              .getByRole('button', { name: label, exact: true })
              .click()
            await page1.locator('canvas').waitFor()
            await page1.waitForTimeout(400)
            await page1.screenshot({
              path: `${shots}/waiting-${view}-${vpName}-${themeId === 'warm-paper' ? 'light' : 'dark'}.png`,
            })
          }
        }
      }
      await page1.setViewportSize({ width: 1440, height: 900 })
      await page1.evaluate(() => {
        localStorage.setItem('agentlemon.theme', 'warm-paper')
      })
    }

    // 4. Now verification.json updates: pending-pass passes, pending-fail fails, pending-pulled is pulled.
    failVerificationFetch = false
    verificationState = {
      v: [
        `skill_${verifiedCatalogId}`,
        'skill_pending-pass-skill',
        'skill_unpublished-text-skill',
      ],
      u: ['skill_pending-fail-skill'],
    }
    await db.doc('pulled_items/current').set({
      keys: ['skill:pending-pulled-skill'],
      updated_at: new Date().toISOString(),
    })
    await db.doc('skills/pending-pulled-skill').update({
      review_status: 'rejected',
    })

    // 5. Open TWO tabs at once to verify Rule 4 (no duplicate copy!).
    const page2 = await context1.newPage()
    await Promise.all([
      page1.goto(`${preview}/stacks?layout=board`),
      page2.goto(`${preview}/stacks?layout=board`),
    ])

    // Either tab may show either notice, whenever its settling finishes, so
    // collect what both show until both have appeared.
    const expected = [
      "Movie Vibe Picker didn't pass AgentLemon's check, so it was removed from Exam prep.",
      'pending-pulled-skill was removed from Exam prep because it was removed as harmful.',
    ]
    const seen = []
    for (let i = 0; i < 80; i++) {
      for (const tab of [page1, page2])
        seen.push(...(await tab.locator('[role="status"]').allTextContents()))
      if (expected.every((text) => seen.some((t) => t.includes(text)))) break
      await page1.waitForTimeout(250)
    }
    for (const text of expected)
      assert.ok(
        seen.some((t) => t.includes(text)),
        `No notice said: ${text}`,
      )

    // Wait for settling across both tabs to finish, then check AI app got EXACTLY ONE copy of pending-pass-skill.
    let aiAfterSettle = await aiAppVisibleKeys(visitor1.uid)
    for (let i = 0; i < 20; i++) {
      if (
        aiAfterSettle.ownedSkills.some((s) =>
          s.id.startsWith('pending-pass-skill'),
        )
      )
        break
      await page1.waitForTimeout(250)
      aiAfterSettle = await aiAppVisibleKeys(visitor1.uid)
    }
    const passedCopies = aiAfterSettle.ownedSkills.filter((s) =>
      s.id.startsWith('pending-pass-skill'),
    )
    assert.equal(passedCopies.length, 1)
    assert.equal(
      aiAfterSettle.ownedSkills.some((s) =>
        s.id.startsWith('pending-fail-skill'),
      ),
      false,
    )
    assert.equal(
      aiAfterSettle.ownedSkills.some((s) =>
        s.id.startsWith('pending-pulled-skill'),
      ),
      false,
    )
    assert.equal(
      aiAfterSettle.ownedSkills.some((s) =>
        s.id.startsWith('never-public-skill'),
      ),
      false,
    )
    assert.equal(
      aiAfterSettle.ownedSkills.some((s) =>
        s.id.startsWith('unpublished-text-skill'),
      ),
      false,
    )
    await page2.close()

    // 6. Moving a card while items settle must not swallow the notice.
    await seedSkill(owner, 'late-fail-skill', 'Late Fail Skill')
    const workRef = db.doc(`users/${visitor1.uid}/private/work_categories`)
    const work = (await workRef.get()).data()
    const target = work.categories.find((c) => c.name === 'Exam prep').id
    await workRef.set({
      ...work,
      by_item: {
        ...work.by_item,
        'skill:Wait1.late-fail-skill': target,
      },
    })
    verificationState = {
      ...verificationState,
      u: [...verificationState.u, 'skill_late-fail-skill'],
    }
    await context1.unroute('**/verification.json')
    await context1.route('**/verification.json', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 5000))
      await route.fulfill({ json: verificationState })
    })
    await page1.goto(`${preview}/stacks?layout=board`)
    const waitingMove = page1.getByRole('button', {
      name: 'Move late-fail-skill',
    })
    await waitingMove.first().click()
    await page1
      .getByRole('dialog')
      .getByRole('button', { name: 'No stack', exact: true })
      .click()
    await page1
      .getByText(/Late Fail Skill didn't pass/)
      .waitFor({ timeout: 15000 })

    await context1.close()
  } finally {
    await browser.close()
  }
})

test('What happened: harmful exclusion, double copy keeps first, fresh read, unshared, failed read, empty account, and phone width', async () => {
  const owner = await person('what-happened-owner', 'What Happened Owner')
  await seedSkill(owner, 'test-1', 'Test One', {
    visibility: 'public',
    review_status: 'approved',
  })
  await seedSkill(owner, 'fresh-wait', 'Fresh Wait Skill', {
    visibility: 'public',
    review_status: 'pending',
  })
  await seedSkill(owner, 'added-later', 'Added Later Skill', {
    visibility: 'public',
    review_status: 'approved',
  })

  await db.doc('pulled_items/current').set({
    keys: ['skill:test-1', 'skill:pending-pulled-skill'],
    updated_at: new Date().toISOString(),
  })

  await db.doc(`profile_stacks/${owner.uid}`).set({
    updated_at: FieldValue.serverTimestamp(),
    stacks: [
      {
        id: 'work:cHarmful',
        name: 'With harmful',
        app: 'other',
        color: 'teal',
        items: [`skill:${verifiedCatalogId}`, 'skill:test-1'],
      },
      {
        id: 'work:cRepeat',
        name: 'Repeat stack',
        app: 'other',
        color: 'teal',
        items: [`skill:${verifiedCatalogId}`, 'skill:fresh-wait'],
        pending: ['skill:fresh-wait'],
      },
      {
        id: 'work:cDynamic',
        name: 'Dynamic stack',
        app: 'other',
        color: 'teal',
        items: [`skill:${verifiedCatalogId}`],
      },
      {
        id: 'work:cUnshare',
        name: 'To unshare',
        app: 'other',
        color: 'teal',
        items: [`skill:${verifiedCatalogId}`],
      },
    ],
  })

  let verificationState = {
    v: [`skill_${verifiedCatalogId}`, 'skill_added-later'],
    u: [],
  }

  const browser = await launch()
  try {
    for (const [label, viewport] of [
      ['desktop', { width: 1440, height: 900 }],
      ['phone', { width: 375, height: 812 }],
    ]) {
      const visitor = await person(`empty-${label}`, `Empty ${label}`)
      await acceptTerms(visitor.uid)
      const context = await browser.newContext({ viewport })
      await context.route('**/verification.json', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(verificationState),
        })
      })
      await context.route('**/skills.json', async (route) => {
        const index = await (await route.fetch()).json()
        const source = index.skills.find((s) => s.id === verifiedCatalogId)
        for (const extraId of ['fresh-wait', 'added-later']) {
          index.skills.push({
            ...source,
            id: extraId,
            name: extraId,
            version: '1.0.1',
            files: source.files,
            author: { ...source.author, uid: owner.uid, handle: owner.handle },
          })
        }
        await route.fulfill({ json: index })
      })
      for (const extraId of ['fresh-wait', 'added-later']) {
        await context.route(`**/skills/${extraId}/**`, async (route) => {
          await route.fulfill({
            json: {
              ...sampleSkill,
              id: extraId,
              name: extraId,
              author: {
                ...sampleSkill.author,
                uid: owner.uid,
                handle: owner.handle,
              },
              files: sampleSkill.files.map((f) => ({
                ...f,
                content: f.content.replace(
                  'name: binomial-option-pricing',
                  `name: ${extraId}`,
                ),
              })),
            },
          })
        })
      }

      const page = await context.newPage()
      await signInOnProfile(page, visitor.email, owner.handle)
      await page.getByRole('tab', { name: /Stacks/ }).click()
      await page.getByRole('heading', { name: 'Repeat stack' }).waitFor()

      // Empty account's first stack: copy "Repeat stack" -> shows waiting item in all 3 views.
      const repeatSection = page.locator('section', {
        has: page.getByRole('heading', { name: 'Repeat stack' }),
      })
      await repeatSection
        .getByRole('button', { name: 'Copy to my stacks' })
        .click()
      await repeatSection
        .getByText(
          'Copied as Repeat stack. 1 item is ready and 1 is waiting for its check.',
        )
        .waitFor()

      // Check all three Stacks views show the waiting item.
      await page.goto(`${preview}/stacks?layout=board`)
      await page.getByText('fresh-wait').waitFor()
      for (const viewLabel of ['Map', 'Constellation']) {
        await page.getByRole('button', { name: viewLabel, exact: true }).click()
        await page.locator('canvas').waitFor()
        await page.getByText('fresh-wait').waitFor()
      }

      // Reload profile and copy the SAME stack again -> second copy gets both, first copy is NOT empty.
      await page.goto(`${preview}/u/${owner.handle}`)
      await page.getByRole('tab', { name: /Stacks/ }).click()
      const repeatSection2 = page.locator('section', {
        has: page.getByRole('heading', { name: 'Repeat stack' }),
      })
      await repeatSection2
        .getByRole('button', { name: 'Copy to my stacks' })
        .click()
      await repeatSection2
        .getByText(
          'Copied as Repeat stack (2). 1 item is ready and 1 is waiting for its check.',
        )
        .waitFor()

      await page.goto(`${preview}/stacks?layout=board`)
      const firstStack = page.locator('section[aria-label="Repeat stack"]')
      const secondStack = page.locator('section[aria-label="Repeat stack (2)"]')
      await firstStack.getByText('fresh-wait').waitFor()
      await secondStack.getByText('fresh-wait').waitFor()

      // Harmful item (even when approved) is never copied and is named with reason.
      await page.goto(`${preview}/u/${owner.handle}`)
      await page.getByRole('tab', { name: /Stacks/ }).click()
      const harmfulSection = page.locator('section', {
        has: page.getByRole('heading', { name: 'With harmful' }),
      })
      await harmfulSection
        .getByRole('button', { name: 'Copy to my stacks' })
        .click()
      await harmfulSection
        .getByText(/Test One was removed as harmful, so it wasn't copied\./)
        .waitFor()

      // Desktop-only fresh read / unshared / failed read checks (same CopyStackButton logic).
      if (label === 'desktop') {
        // Item added after profile opened is picked up by fresh server read.
        const dynRef = db.doc(`profile_stacks/${owner.uid}`)
        const dynData = (await dynRef.get()).data()
        await dynRef.set({
          ...dynData,
          stacks: dynData.stacks.map((s) =>
            s.id === 'work:cDynamic'
              ? { ...s, items: [...s.items, 'skill:added-later'] }
              : s,
          ),
        })
        const dynSection = page.locator('section', {
          has: page.getByRole('heading', { name: 'Dynamic stack' }),
        })
        await dynSection
          .getByRole('button', { name: 'Copy to my stacks' })
          .click()
        await dynSection
          .getByText('Copied as Dynamic stack. 2 items are ready.')
          .waitFor()

        // Stack that stopped being shared after profile opened.
        const unshareData = (await dynRef.get()).data()
        await dynRef.set({
          ...unshareData,
          stacks: unshareData.stacks.filter((s) => s.id !== 'work:cUnshare'),
        })
        const unshareSection = page.locator('section', {
          has: page.getByRole('heading', { name: 'To unshare' }),
        })
        await unshareSection
          .getByRole('button', { name: 'Copy to my stacks' })
          .click()
        await unshareSection
          .getByText('This stack is not shared anymore.')
          .waitFor()

        // Failed server read of profile_stacks.
        await page.goto(`${preview}/u/${owner.handle}`)
        await page.getByRole('tab', { name: /Stacks/ }).click()
        await context.setOffline(true)
        const failSection = page.locator('section', {
          has: page.getByRole('heading', { name: 'Dynamic stack' }),
        })
        await failSection
          .getByRole('button', { name: 'Copy to my stacks' })
          .click()
        await failSection
          .getByText('Could not read this stack from the server. Try again.')
          .waitFor()
        await context.setOffline(false)
      }

      await context.close()
    }
  } finally {
    await browser.close()
  }
})

test('a copy that keeps failing is tried once, and Undo brings back a hidden waiting item', async () => {
  const { emptyStacksDoc } = await import('../../src/lib/stacks.ts')
  const owner = await person('retry-owner', 'Retry Owner')
  await seedSkill(owner, 'not-public-yet', 'Not Public Yet', {
    review_status: 'pending',
  })
  await db.doc('pulled_items/current').set({ keys: [], updated_at: at })

  const browser = await launch()
  async function visit(handle, emailVerified, marker) {
    const visitor = await person(handle, handle)
    await acceptTerms(visitor.uid)
    if (!emailVerified)
      await accounts.updateUser(visitor.uid, { emailVerified })
    await db
      .doc(`users/${visitor.uid}/private/stacks`)
      .set(emptyStacksDoc(new Date(at)))
    const ref = db.doc(`users/${visitor.uid}/private/work_categories`)
    await ref.set({
      schema_version: 1,
      categories: [{ id: 'cAAAA', name: 'Exam prep' }],
      by_item: { [marker]: 'cAAAA' },
      updated_at: at,
    })
    const context = await browser.newContext()
    await context.route('**/verification.json', (route) =>
      route.fulfill({ json: { v: [`skill_${verifiedCatalogId}`], u: [] } }),
    )
    const page = await context.newPage()
    await signInOnProfile(page, visitor.email, owner.handle)
    return { ref, context, page }
  }

  try {
    // An unconfirmed email cannot save a copy, every time.
    const failing = await visit(
      'unconfirmed-visitor',
      false,
      `skill:Wait1_abc12345.${verifiedCatalogId}`,
    )
    let writes = 0
    const stop = failing.ref.onSnapshot(() => writes++)
    await failing.page.goto(`${preview}/stacks?layout=board`)
    await failing.page.waitForTimeout(8000)
    stop()
    // The first read, the claim and the put back.
    assert.ok(writes <= 3, `work_categories changed ${writes} times`)
    assert.deepEqual(Object.keys((await failing.ref.get()).data().by_item), [
      `skill:Wait1_abc12345.${verifiedCatalogId}`,
    ])
    await failing.context.close()

    const undo = await visit(
      'undo-visitor',
      true,
      'skill:Wait0_abc12345.not-public-yet',
    )
    await undo.page.goto(`${preview}/stacks?layout=board`)
    await undo.page
      .getByRole('button', { name: /not-public-yet/ })
      .filter({ hasText: 'Pending' })
      .click()
    const dialog = undo.page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Hide from Stacks' }).click()
    await dialog.getByRole('button', { name: /^Hide/ }).click()
    await undo.page.getByRole('button', { name: 'Undo' }).click()
    await undo.page
      .getByRole('button', { name: 'Move not-public-yet' })
      .waitFor()
    assert.deepEqual((await undo.ref.get()).data().by_item, {
      'skill:Wait0_abc12345.not-public-yet': 'cAAAA',
    })
  } finally {
    await browser.close()
  }
})
