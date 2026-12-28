// Run against the emulator preview with Auth and Firestore emulators running.
// Blocking someone from a profile, an item and a comment hides their items,
// comments and profile everywhere; Settings lists the blocks and undoes them;
// an old Rooms block (users/<uid>/chat_blocks) counts too.
// Shots go to AGENTLEMON_SHOTS.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore } from 'firebase-admin/firestore'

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
  return { uid, handle, name, email: `${handle}@example.com` }
}

async function signIn(page, email) {
  await page.goto(`${preview}/skills/new`)
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.locator('button[type=submit]').click()
  await page.waitForURL(/\/skills\/new/)
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
}

// Two outside authors, one agent each, a skill by the one to be blocked, and
// comments from both on a third skill.
async function seedCatalog(page, bad, good, commentSkill) {
  await page.route('**/catalog.json', async (route) => {
    const response = await route.fetch()
    const catalog = await response.json()
    for (const a of [bad, good])
      catalog.push({
        ...catalog[0],
        id: `${a.handle}-brief`,
        name: `${a.name} brief`,
        author: { uid: a.uid, name: a.name, handle: a.handle, verified: false },
      })
    await route.fulfill({ response, json: catalog })
  })
  await page.route('**/skills.json', async (route) => {
    const response = await route.fetch()
    const index = await response.json()
    index.skills[0] = {
      ...index.skills[0],
      author: {
        uid: bad.uid,
        name: bad.name,
        handle: bad.handle,
        verified: false,
      },
    }
    await route.fulfill({ response, json: index })
  })
  await page.route(`**/ratings/skill/${commentSkill}.json`, (route) =>
    route.fulfill({
      json: {
        thumbs_up: 0,
        thumbs_down: 0,
        comments: [
          {
            id: 'c1',
            author_handle: bad.handle,
            body: `Words from ${bad.name}`,
            created_at: '2026-12-20T00:00:00.000Z',
          },
          {
            id: 'c2',
            author_handle: good.handle,
            body: `Words from ${good.name}`,
            created_at: '2026-12-21T00:00:00.000Z',
          },
        ],
      },
    }),
  )
}

async function run(t, width, setup) {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
  t.after(() => browser.close())
  const stamp = String(Date.now()).slice(-6)
  const me = await person(`viewer-${width}-${stamp}`, 'Vera Viewer')
  const bad = await person(`blocked-${width}-${stamp}`, 'Bo Blocked')
  const good = await person(`friendly-${width}-${stamp}`, 'Fay Friendly')
  const skills = await (await fetch(`${preview}/skills.json`)).json()
  const blockedSkill = skills.skills[0].id
  const commentSkill = skills.skills[1].id
  await setup?.({ me, bad })
  const context = await browser.newContext({ viewport: { width, height: 900 } })
  await context.addInitScript(() =>
    localStorage.setItem('agentlemon.firstVisit.seen', '1'),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await seedCatalog(page, bad, good, commentSkill)
  await signIn(page, me.email)
  return { page, me, bad, good, blockedSkill, commentSkill, errors }
}

// The page shows a change before the server has it, so wait for the record.
async function gone(path) {
  for (let i = 0; i < 40; i++) {
    if (!(await db.doc(path).get()).exists) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  assert.fail(`${path} still exists`)
}

const shot = async (page, name, width) =>
  shots && (await page.screenshot({ path: `${shots}/${name}-${width}.png` }))

for (const width of [1440, 375]) {
  test(`Block from an item, a comment and a profile at ${width}px`, async (t) => {
    const { page, me, bad, good, blockedSkill, commentSkill, errors } =
      await run(t, width)

    // 1. Open the agent by the person to be blocked and block them there.
    await page.goto(`${preview}/agents/${bad.handle}-brief`)
    const modal = page.getByRole('dialog')
    await modal.getByRole('button', { name: 'Block', exact: true }).click()
    const confirm = page.getByRole('dialog', {
      name: `Block @${bad.handle}?`,
    })
    await confirm.waitFor()
    await shot(page, 'block-confirm', width)
    await confirm.getByRole('button', { name: 'Block', exact: true }).click()
    await page.getByText(`You blocked @${bad.handle}, so this agent`).waitFor()
    await shot(page, 'block-item-hidden', width)
    const record = await db.doc(`users/${me.uid}/chat_blocks/${bad.uid}`).get()
    assert.ok(record.exists, 'the block is stored in chat_blocks')
    assert.deepEqual(Object.keys(record.data()), ['created_at'])
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.goto(`${preview}/agents`)
    await page.getByText(`${good.name} brief`).first().waitFor()
    assert.equal(await page.getByText(`${bad.name} brief`).count(), 0)

    // 2. Their skill is gone from the list, the search, and its own page.
    await page.goto(`${preview}/skills`)
    await page.getByText(`${blockedSkill}`, { exact: true }).first().waitFor({
      state: 'detached',
      timeout: 4000,
    })
    await page.goto(`${preview}/skills/${blockedSkill}`)
    await page.getByText('so this skill is hidden').waitFor()

    // 3. Their profile says so and offers Unblock.
    await page.goto(`${preview}/u/${bad.handle}`)
    await page.getByText(`You blocked @${bad.handle}.`).waitFor()
    await shot(page, 'block-profile', width)

    // 4. Settings lists the block; Unblock brings the agent back.
    await page.goto(`${preview}/settings?section=blocked`)
    await page.getByText(`@${bad.handle}`).waitFor()
    await shot(page, 'block-settings', width)
    await page.getByRole('button', { name: `Unblock ${bad.handle}` }).click()
    await page.getByText('You have not blocked anyone.').waitFor()
    await gone(`users/${me.uid}/chat_blocks/${bad.uid}`)
    await page.goto(`${preview}/agents`)
    await page.getByText(`${bad.name} brief`).first().waitFor()

    // 5. Comments: the blocked person's comment hides, the other stays.
    await page.goto(`${preview}/skills/${commentSkill}`)
    await page.getByText(`Words from ${bad.name}`).waitFor()
    await page.getByText('Comments (2)').waitFor()
    await shot(page, 'block-comments-before', width)
    await page
      .getByRole('listitem')
      .filter({ hasText: `Words from ${bad.name}` })
      .getByRole('button', { name: 'Block' })
      .click()
    await page
      .getByRole('dialog', { name: `Block @${bad.handle}?` })
      .getByRole('button', { name: 'Block', exact: true })
      .click()
    await page.getByText('Comments (1)').waitFor()
    assert.equal(await page.getByText(`Words from ${bad.name}`).count(), 0)
    await page.getByText(`Words from ${good.name}`).waitFor()
    await shot(page, 'block-comments-after', width)

    // 6. Block someone from a profile page, then undo it from the same page.
    await page.goto(`${preview}/u/${good.handle}`)
    await page.getByRole('button', { name: 'Block', exact: true }).click()
    await page
      .getByRole('dialog', { name: `Block @${good.handle}?` })
      .getByRole('button', { name: 'Block', exact: true })
      .click()
    await page.getByText(`You blocked @${good.handle}.`).waitFor()
    await page.getByRole('button', { name: /^Unblock/ }).click()
    await page.getByRole('button', { name: 'Block', exact: true }).waitFor()
    assert.deepEqual(errors, [])
  })

  test(`An old Rooms block hides the person everywhere at ${width}px`, async (t) => {
    const { page, bad, good } = await run(t, width, async ({ me, bad }) => {
      await db
        .doc(`users/${me.uid}/chat_blocks/${bad.uid}`)
        .set({ created_at: FieldValue.serverTimestamp() })
    })
    await page.goto(`${preview}/agents`)
    await page.getByText(`${good.name} brief`).first().waitFor()
    assert.equal(await page.getByText(`${bad.name} brief`).count(), 0)
    await page.goto(`${preview}/settings?section=blocked`)
    await page.getByText(`@${bad.handle}`).waitFor()
  })

  test(`Blocking removes their follow of you at ${width}px`, async (t) => {
    const { page, me, bad } = await run(t, width, async ({ me, bad }) => {
      await db.doc(`users/${me.uid}/followers/${bad.uid}`).set({
        follower_uid: bad.uid,
        target_uid: me.uid,
        status: 'active',
        created_at: FieldValue.serverTimestamp(),
      })
    })
    await page.goto(`${preview}/u/${bad.handle}`)
    await page.getByRole('button', { name: 'Block', exact: true }).click()
    await page
      .getByRole('dialog', { name: `Block @${bad.handle}?` })
      .getByRole('button', { name: 'Block', exact: true })
      .click()
    await page.getByText(`You blocked @${bad.handle}.`).waitFor()
    await gone(`users/${me.uid}/followers/${bad.uid}`)
  })
}
