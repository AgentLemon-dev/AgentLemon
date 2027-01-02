// Run against the emulator preview with Auth and Firestore emulators running.
// A person with a liked skill (this browser last saw an older version) and a
// pending follow request opens the bell: two alerts, Approve, Dismiss.
// Shots go to AGENTLEMON_SHOTS.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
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
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const accounts = getAuth(app)
const db = getFirestore(app)
const password = 'a-practice-password'
const skillId = 'binomial-option-pricing'

async function person(handle, name) {
  const { uid } = await accounts.createUser({
    email: `${handle}@example.com`,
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
  return uid
}

async function signIn(page, handle) {
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(`${handle}@example.com`)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
}

function privateCopy(id, uid, handle) {
  const [sample] = JSON.parse(readFileSync('dist/skills.json', 'utf8')).skills
  const full = JSON.parse(
    readFileSync(`dist/skills/${sample.id}/${sample.version}.json`, 'utf8'),
  )
  return {
    ...full,
    id,
    author: { uid, name: handle, handle, verified: false },
    owner_uid: uid,
    visibility: 'private',
    review_status: 'pending',
    stats: {
      updated_at: new Date().toISOString(),
      thumbs_up: 0,
      thumbs_down: 0,
    },
  }
}

async function signOut(page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  const confirmation = page.getByRole('dialog', { name: 'Sign out?' })
  await confirmation.getByRole('button', { name: 'Sign out' }).click()
  // Signed out, the top bar offers Sign in again.
  await page.locator('header').getByText('Sign in', { exact: true }).waitFor()
}

async function seedBellSeen(uid) {
  await db.doc(`users/${uid}/private/bell_seen`).set({
    bell_seen_schema_version: 1,
    saved: {},
    first_seen: {},
    updated_at: new Date().toISOString(),
  })
}

async function seedPulledSkill(reviewStatus) {
  await db.doc(`skills/${skillId}`).set({
    id: skillId,
    name: 'Binomial option pricing',
    visibility: 'public',
    review_status: reviewStatus,
    stats: { updated_at: new Date().toISOString() },
  })
  await db.doc('pulled_items/current').set({
    keys: [`skill:${skillId}`],
    updated_at: new Date().toISOString(),
  })
}

for (const width of [1440, 375]) {
  test(`Liked update and follow request in the bell at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-6)
    const handle = `alerts-${width}-${stamp}`
    const uid = await person(handle, 'Alert Person')
    const asker = await person(`asker-${width}-${stamp}`, 'Sam Asker')
    await db.doc(`account_privacy/${uid}`).set({ private: true })
    await db.doc(`users/${uid}/followers/${asker}`).set({
      follower_uid: asker,
      target_uid: uid,
      status: 'pending',
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`liked/${uid}`).set({
      items: [`skill:${skillId}`],
      visibility: 'private',
      updated_at: FieldValue.serverTimestamp(),
    })
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    await db.doc(`users/${uid}/private/bell_seen`).set({
      bell_seen_schema_version: 1,
      saved: { [`skill:${skillId}`]: '0.0.1' },
      first_seen: {},
      updated_at: '2026-12-13T00:00:00.000Z',
    })
    await context.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))

    await page.goto(`${preview}/skills/new`)
    await page.locator('input[type=email]').fill(`${handle}@example.com`)
    await page.locator('input[type=password]').fill(password)
    await page.getByRole('checkbox').check()
    await page.locator('button[type=submit]').click()
    await page.locator('input[type=email]').waitFor({ state: 'detached' })
    await termsSaved(page)

    await page.goto(`${preview}/skills/${skillId}`)
    const bell = page.getByRole('button', { name: 'Updates, 2 new' })
    await bell.waitFor()
    await bell.click()
    const panel = page.getByRole('dialog', { name: 'Updates' })
    await panel.getByText('follow request').waitFor()
    await panel.getByText('A skill you liked was updated').waitFor()
    assert.ok(await panel.getByText('Sam Asker').isVisible())
    // Newest first: the request was made just now, the skill was updated earlier.
    const order = await panel.locator('li').allInnerTexts()
    assert.match(order[0], /follow request/)
    assert.match(order[1], /you liked was updated/)
    const record = await db.doc(`users/${uid}/private/bell_seen`).get()
    assert.ok(record.data().first_seen[`skill:${skillId}@1.0.1`])
    if (shots)
      await page.screenshot({ path: `${shots}/bell-alerts-${width}.png` })

    await panel.getByRole('button', { name: 'Approve' }).click()
    await panel.getByText('follow request').waitFor({ state: 'detached' })
    const follow = await db.doc(`users/${uid}/followers/${asker}`).get()
    assert.equal(follow.data().status, 'active')

    await panel.getByRole('button', { name: 'Dismiss' }).click()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
    assert.deepEqual(errors, [])
  })
}

for (const [width, theme] of [
  [1440, 'light'],
  [1440, 'dark'],
  [375, 'light'],
  [375, 'dark'],
]) {
  test(`Restored saved-copy notice, ${width}px ${theme}, and account isolation`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-6)
    const firstHandle = `restore-${width}-${stamp}`
    const secondHandle = `never-warned-${width}-${stamp}`
    const uid = await person(firstHandle, 'Restore Person')
    const otherUid = await person(secondHandle, 'Other Person')
    await seedBellSeen(uid)
    await seedBellSeen(otherUid)
    await seedPulledSkill('pending')
    await db.doc(`liked/${uid}`).set({
      items: [`skill:${skillId}`],
      visibility: 'private',
      updated_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`liked/${otherUid}`).set({
      items: [`skill:${skillId}`],
      visibility: 'private',
      updated_at: FieldValue.serverTimestamp(),
    })
    const copyId = `my-copy-${stamp}`
    // The bell only counts a copy it can read as a whole skill record.
    await db.doc(`skills/${copyId}`).set(privateCopy(copyId, uid, firstHandle))
    await db.doc(`users/${uid}/private/saved_copies`).set({
      saved_copies_schema_version: 1,
      updated_at: new Date().toISOString(),
      copies: {
        [`skill:${copyId}`]: {
          source: `skill:${skillId}`,
          version: '1.0.0',
          name: 'Binomial option pricing',
          author: firstHandle,
          follow: false,
          saved_at: new Date().toISOString(),
        },
      },
    })
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    })
    await context.addInitScript((selectedTheme) => {
      localStorage.setItem('agentlemon.firstVisit.seen', '1')
      localStorage.setItem(
        'agentlemon.theme',
        selectedTheme === 'dark' ? 't5' : 't1',
      )
    }, theme)
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    await signIn(page, firstHandle)
    await page.goto(`${preview}/skills/${skillId}`)
    await page.getByRole('button', { name: 'Updates, 1 new' }).waitFor()
    await page.getByRole('button', { name: 'Updates, 1 new' }).click()
    const panel = page.getByRole('dialog', { name: 'Updates' })
    await panel.getByText('The original was removed as harmful.').waitFor()
    await panel.getByRole('button', { name: 'Dismiss' }).click()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()

    // An approved edit stays locked while its key remains on the removed list.
    await db.doc(`skills/${skillId}`).update({ review_status: 'approved' })
    await page.reload()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
    assert.equal(
      await page
        .getByText('This was restored. Your saved copy is unlocked.')
        .count(),
      0,
    )

    // Removing the key unlocks the existing copy, even if the original is gone.
    await db.doc(`skills/${skillId}`).delete()
    await db.doc('pulled_items/current').set({
      keys: [],
      updated_at: new Date().toISOString(),
    })
    await page.reload()
    await page.getByRole('button', { name: 'Updates, 1 new' }).waitFor()
    await page.getByRole('button', { name: 'Updates, 1 new' }).click()
    const restored = page.getByRole('dialog', { name: 'Updates' })
    const restoredText = restored.getByText(
      'This was restored. Your saved copy is unlocked.',
    )
    await restoredText.waitFor()
    await restored.getByRole('link', { name: 'Open My items' }).waitFor()
    await restored.getByRole('button', { name: 'Dismiss' }).waitFor()
    assert.equal(
      await restored
        .getByText('This was restored. You can use it again.')
        .count(),
      0,
    )
    const label = restored.getByText('restored', { exact: true })
    assert.ok(await label.isVisible())
    assert.doesNotMatch(await label.getAttribute('class'), /danger/)
    if (shots) {
      await mkdir(shots, { recursive: true })
      await page.screenshot({
        path: `${shots}/restored-bell-${width}-${theme}.png`,
      })
    }

    await signOut(page)
    await signIn(page, secondHandle)
    await page.goto(`${preview}/skills/${skillId}`)
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
    await page.getByRole('button', { name: 'Updates, nothing new' }).click()
    assert.equal(
      await page
        .getByText('This was restored. Your saved copy is unlocked.')
        .count(),
      0,
    )
    assert.equal(
      await page.getByText('This was restored. You can use it again.').count(),
      0,
    )
    await signOut(page)
    await signIn(page, firstHandle)
    await page.goto(`${preview}/skills/${skillId}`)
    await page.getByRole('button', { name: 'Updates, 1 new' }).waitFor()
    await page.getByRole('button', { name: 'Updates, 1 new' }).click()
    await page
      .getByText('This was restored. Your saved copy is unlocked.')
      .waitFor()
    await page.getByRole('button', { name: 'Dismiss' }).click()
    await page.reload()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()

    // A second remove/restore cycle can notify again in the same browser.
    await seedPulledSkill('pending')
    await page.reload()
    await page.getByRole('button', { name: 'Updates, 1 new' }).waitFor()
    await page.getByRole('button', { name: 'Updates, 1 new' }).click()
    await page.getByText('The original was removed as harmful.').waitFor()
    await page.getByRole('button', { name: 'Dismiss' }).click()
    await db.doc(`skills/${skillId}`).delete()
    await db.doc('pulled_items/current').set({
      keys: [],
      updated_at: new Date().toISOString(),
    })
    await page.reload()
    await page.getByRole('button', { name: 'Updates, 1 new' }).waitFor()
    await page.getByRole('button', { name: 'Updates, 1 new' }).click()
    await page
      .getByText('This was restored. Your saved copy is unlocked.')
      .waitFor()
    await db.doc('pulled_items/current').set({
      keys: [],
      updated_at: new Date().toISOString(),
    })
  })
}

test('a liked item that is public again gets the use notice; a missing item does not', async (t) => {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL,
  })
  t.after(() => browser.close())
  const stamp = String(Date.now()).slice(-6)
  const handle = `liked-restore-${stamp}`
  const uid = await person(handle, 'Liked Person')
  await seedBellSeen(uid)
  await seedPulledSkill('pending')
  await db.doc(`liked/${uid}`).set({
    items: [`skill:${skillId}`],
    visibility: 'private',
    updated_at: FieldValue.serverTimestamp(),
  })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  })
  await context.addInitScript(() =>
    localStorage.setItem('agentlemon.firstVisit.seen', '1'),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  await signIn(page, handle)
  await page.goto(`${preview}/skills/${skillId}`)
  await page.getByRole('button', { name: 'Updates, 1 new' }).click()
  await page.getByText('You liked this. It was removed as harmful.').waitFor()
  await db.doc(`skills/${skillId}`).update({ review_status: 'approved' })
  await db.doc('pulled_items/current').set({
    keys: [],
    updated_at: new Date().toISOString(),
  })
  await page.reload()
  await page.getByRole('button', { name: 'Updates, 1 new' }).waitFor()
  await page.getByRole('button', { name: 'Updates, 1 new' }).click()
  await page.getByText('This was restored. You can use it again.').waitFor()
  assert.equal(
    await page.getByRole('link', { name: 'Open My items' }).count(),
    0,
  )
  await page.getByRole('button', { name: 'Dismiss' }).click()
  await page.reload()
  await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()

  await seedPulledSkill('pending')
  await page.reload()
  await page.getByRole('button', { name: 'Updates, 1 new' }).click()
  await page.getByText('You liked this. It was removed as harmful.').waitFor()
  await db.doc(`skills/${skillId}`).delete()
  await db.doc('pulled_items/current').set({
    keys: [],
    updated_at: new Date().toISOString(),
  })
  await page.reload()
  await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
})

test('a failed re-check keeps the removal warning on screen', async (t) => {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL,
  })
  t.after(() => browser.close())
  const handle = `offline-check-${String(Date.now()).slice(-6)}`
  const uid = await person(handle, 'Offline Person')
  await seedBellSeen(uid)
  await seedPulledSkill('pending')
  await db.doc(`liked/${uid}`).set({
    items: [`skill:${skillId}`],
    visibility: 'private',
    updated_at: FieldValue.serverTimestamp(),
  })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  })
  await context.addInitScript(() => {
    localStorage.setItem('agentlemon.firstVisit.seen', '1')
    const now = Date.now
    Date.now = () => now() + (window.__later ?? 0)
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  await signIn(page, handle)
  await page.goto(`${preview}/skills/${skillId}`)
  await page.getByRole('button', { name: 'Updates, 1 new' }).click()
  const warning = page.getByText('You liked this. It was removed as harmful.')
  await warning.waitFor()

  // Ten minutes later the tab is looked at again, with no connection.
  await context.setOffline(true)
  await page.evaluate(() => {
    window.__later = 10 * 60 * 1000
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForTimeout(15000)
  assert.equal(await warning.count(), 1)
})

test('blocked browser storage cannot turn a removal into a restore notice', async (t) => {
  const browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL,
  })
  t.after(() => browser.close())
  const stamp = String(Date.now()).slice(-6)
  const handle = `blocked-storage-${stamp}`
  const uid = await person(handle, 'Storage Person')
  await seedBellSeen(uid)
  await seedPulledSkill('pending')
  await db.doc(`liked/${uid}`).set({
    items: [`skill:${skillId}`],
    visibility: 'private',
    updated_at: FieldValue.serverTimestamp(),
  })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  })
  await context.addInitScript(() => {
    localStorage.setItem('agentlemon.firstVisit.seen', '1')
    const get = Storage.prototype.getItem
    const set = Storage.prototype.setItem
    Storage.prototype.getItem = function (key) {
      if (key.startsWith('agentlemon.bell.pulled-history.'))
        throw new DOMException('Storage blocked')
      return get.call(this, key)
    }
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('agentlemon.bell.pulled-history.'))
        throw new DOMException('Storage blocked')
      return set.call(this, key, value)
    }
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  await signIn(page, handle)
  await page.goto(`${preview}/skills/${skillId}`)
  await page.getByRole('button', { name: 'Updates, 1 new' }).click()
  await page.getByText('You liked this. It was removed as harmful.').waitFor()
  await db.doc(`skills/${skillId}`).update({ review_status: 'approved' })
  await db.doc('pulled_items/current').set({
    keys: [],
    updated_at: new Date().toISOString(),
  })
  await page.reload()
  await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
  assert.equal(
    await page.getByText('This was restored. You can use it again.').count(),
    0,
  )
})

for (const width of [1440, 375]) {
  test(`New follower alert on a public account at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-6)
    const handle = `pubfol-${width}-${stamp}`
    const uid = await person(handle, 'Public Person')
    const fan = await person(`fan-${width}-${stamp}`, 'Fran Fan')
    await db.doc(`users/${uid}/followers/${fan}`).set({
      follower_uid: fan,
      target_uid: uid,
      status: 'active',
      created_at: FieldValue.serverTimestamp(),
    })
    await db.doc(`users/${uid}/private/bell_seen`).set({
      bell_seen_schema_version: 1,
      saved: {},
      first_seen: { 'followers-seen': '2026-12-01T00:00:00.000Z' },
      updated_at: '2026-12-13T00:00:00.000Z',
    })
    const context = await browser.newContext({
      viewport: { width, height: 900 },
    })
    await context.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    const page = await context.newPage()
    page.setDefaultTimeout(12000)
    await page.goto(`${preview}/skills/new`)
    await page.locator('input[type=email]').fill(`${handle}@example.com`)
    await page.locator('input[type=password]').fill(password)
    await page.getByRole('checkbox').check()
    await page.locator('button[type=submit]').click()
    await page.locator('input[type=email]').waitFor({ state: 'detached' })
    await termsSaved(page)
    await page.goto(`${preview}/skills/${skillId}`)
    const bell = page.getByRole('button', { name: 'Updates, 1 new' })
    await bell.waitFor()
    await bell.click()
    const panel = page.getByRole('dialog', { name: 'Updates' })
    await panel.getByText('new follower', { exact: true }).waitFor()
    await panel.getByText('Fran Fan').waitFor()
    if (shots)
      await page.screenshot({ path: `${shots}/bell-follower-${width}.png` })
    await panel.getByRole('button', { name: 'Dismiss' }).click()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Updates, nothing new' }).waitFor()
  })
}
