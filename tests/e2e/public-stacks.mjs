// Emulator-only browser checks for Stacks. Set AGENTLEMON_SHOTS to capture the layouts.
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
const exampleId = 'binomial-option-pricing'
const sample = JSON.parse(
  await readFile(
    new URL(`../../public/skills/${exampleId}/1.0.1.json`, import.meta.url),
    'utf8',
  ),
)
const ais = [
  {
    id: 'claude',
    name: 'Claude',
    app: 'claude',
    color: 'orange',
    capabilities: ['browse'],
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    app: 'chatgpt',
    color: 'teal',
    capabilities: ['code'],
  },
]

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

async function signIn(page, email) {
  await page.addInitScript(() =>
    localStorage.setItem('agentlemon.firstVisit.seen', '1'),
  )

  await page.goto(`${preview}/stacks?layout=ais`)
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('dialog').getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
}

const launch = () =>
  chromium.launch({
    executablePath: process.env.AGENTLEMON_CHROMIUM,
    channel: process.env.CHROME_CHANNEL,
  })
const privateDoc = (owner, id) => db.doc(`users/${owner.uid}/private/${id}`)
const shares = (owner) => db.doc(`profile_stacks/${owner.uid}`)
const shareSwitch = (page, name) =>
  page.getByRole('switch', { name: `Show ${name} on your profile` })
async function skill(
  owner,
  id,
  name,
  visibility = 'private',
  instructions = 'Explain the result in plain words and include one example.',
) {
  await db.doc(`skills/${id}`).set({
    ...sample,
    id,
    name: id,
    title: name,
    description: 'A local test item.',
    owner_uid: owner.uid,
    visibility,
    author: {
      uid: owner.uid,
      handle: owner.handle,
      name: owner.name,
      verified: false,
    },
    version: '1.0.0',
    stats: { updated_at: at },
    review_status: visibility === 'public' ? 'approved' : 'pending',
    files: [
      {
        path: 'SKILL.md',
        kind: 'instructions',
        content: `---\nname: ${id}\ndescription: A local test item.\n---\n${instructions}\n`,
      },
    ],
  })
}

async function seed(suffix) {
  const owner = await person(`sharer-${suffix}`, 'Stack Owner')
  const visitor = await person(`visitor-${suffix}`, 'Stack Visitor')
  const skillA = `finance-notes-${suffix}`
  const skillB = `reading-list-${suffix}`
  const skillC = `job-checklist-${suffix}`
  const skillD = `shared-notes-${suffix}`
  const council = `research-desk-${suffix}`
  await Promise.all([
    skill(owner, skillA, 'Finance notes'),
    skill(owner, skillB, 'Reading list'),
    skill(owner, skillC, 'Job checklist'),
    skill(owner, skillD, 'Shared notes', 'public'),
    db.doc(`councils/${council}`).set({
      council_schema_version: 1,
      id: council,
      name: 'Research desk',
      description: 'Prepare a research summary.',
      instructions: 'Organize the notes and then summarize them.',
      version: '1.0.0',
      tags: ['research'],
      owner_uid: owner.uid,
      visibility: 'private',
      review_status: 'pending',
      author: {
        uid: owner.uid,
        handle: owner.handle,
        name: owner.name,
        verified: false,
      },
      stats: { updated_at: at },
      members: [
        {
          ref: { kind: 'skill', id: skillA, version: '1.0.0' },
          order: 1,
          role: 'Read the figures',
        },
        {
          ref: { kind: 'skill', id: skillB, version: '1.0.0' },
          order: 2,
          role: 'Summarize the notes',
        },
      ],
    }),
  ])
  const coverage = {
    stacks_schema_version: 1,
    stacks: ais,
    rules: [{ id: 'r1', when: { saved_from: 'claude' }, to: 'claude' }],
    placements: {
      [`skill:${skillA}`]: {
        stacks: ['claude'],
        placed_by: 'user',
        updated_at: at,
      },
      [`skill:${skillB}`]: {
        stacks: ['chatgpt'],
        placed_by: 'user',
        updated_at: at,
      },
      [`skill:${skillD}`]: {
        stacks: ['claude'],
        placed_by: 'user',
        updated_at: at,
      },
      [`council:${council}`]: {
        stacks: ['claude', 'chatgpt'],
        members: {
          [`skill:${skillA}`]: 'claude',
          [`skill:${skillB}`]: 'chatgpt',
        },
        placed_by: 'user',
        updated_at: at,
      },
    },
    updated_at: at,
  }
  const categories = {
    schema_version: 1,
    categories: [
      { id: 'c1', name: 'Finance classes' },
      { id: 'c2', name: 'Job search' },
      { id: 'c3', name: 'Shared reading' },
    ],
    by_item: {
      [`skill:${skillA}`]: 'c1',
      [`skill:${skillB}`]: 'c1',
      [`council:${council}`]: 'c2',
      [`skill:${skillD}`]: 'c3',
      // An old bookmark: stored, but Stacks must not show or share it.
      [`skill:${exampleId}`]: 'c3',
    },
    updated_at: at,
  }
  await privateDoc(owner, 'stacks').set(coverage)
  await privateDoc(owner, 'work_categories').set(categories)
  await privateDoc(owner, 'stack_pins').set({
    stack_pins_schema_version: 1,
    updated_at: at,
    pins: {
      [`skill:${exampleId}`]: {
        version: '1.0.1',
        name: 'Binomial option pricing',
        author: 'AgentLemon',
        stacks: ['claude'],
        pinned_at: at,
      },
    },
  })
  await shares(owner).set({
    stacks: [
      {
        id: 'claude',
        name: 'Claude',
        app: 'claude',
        color: 'orange',
        items: [`skill:${exampleId}`],
      },
    ],
    updated_at: FieldValue.serverTimestamp(),
  })
  return {
    owner,
    visitor,
    coverage,
    categories,
    skillA,
    skillB,
    skillC,
    skillD,
    council,
  }
}

async function waitForMigration(page, data) {
  try {
    await page
      .getByText('Your old AI shares were turned off.', { exact: false })
      .waitFor({ timeout: 45_000 })
  } catch (error) {
    throw new Error(
      `The Stacks page did not finish migration. Visible messages: ${await page.getByRole('alert').allTextContents()}. Headings: ${await page.getByRole('heading').allTextContents()}`,
      { cause: error },
    )
  }
  assert.deepEqual((await shares(data.owner).get()).data().stacks, [])
  assert.deepEqual(
    (await privateDoc(data.owner, 'stacks').get()).data(),
    data.coverage,
  )
  assert.deepEqual(
    (await privateDoc(data.owner, 'work_categories').get()).data(),
    data.categories,
  )
}

async function board(page) {
  await page.getByRole('button', { name: 'Board', exact: true }).click()
}

async function start(page, name = 'Finance classes') {
  await shareSwitch(page, name).click()
  await page
    .getByRole('heading', { name: 'Not everything in this stack is public' })
    .waitFor()
  await page.getByRole('button', { name: 'Make all public' }).click()
}

async function review(page, address) {
  if (address)
    await page
      .getByRole('textbox', { name: 'Public web address' })
      .fill(address)
  await page.getByRole('button', { name: 'Review item' }).click()
  await page.getByRole('button', { name: 'Confirm and publish' }).click()
}

for (const width of [1440, 375]) {
  for (const [mode, theme] of [
    ['light', 't1'],
    ['dark', 't5'],
  ]) {
    test(`All views, keyboard and share dialog at ${width}px in ${mode}`, async (t) => {
      const browser = await launch()
      t.after(() => browser.close())
      const data = await seed(
        `${width}-${mode}-${String(Date.now()).slice(-5)}`,
      )
      const page = await browser.newPage({
        viewport: { width, height: width === 375 ? 812 : 900 },
        reducedMotion: 'reduce',
      })
      await page.addInitScript(
        (id) => localStorage.setItem('agentlemon.theme', id),
        theme,
      )
      await signIn(page, data.owner.email)
      await waitForMigration(page, data)
      async function screenshot(name) {
        if (!shots) return
        await mkdir(shots, { recursive: true })
        await page.evaluate(() => document.fonts.ready)
        await page.screenshot({ path: `${shots}/${name}-${width}-${mode}.png` })
      }
      for (const view of ['Constellation', 'Map', 'Board']) {
        await page.getByRole('button', { name: view, exact: true }).click()
        if (view !== 'Board') await page.locator('canvas').waitFor()
        await screenshot(view.toLowerCase())
      }
      const claude = page
        .getByRole('group', { name: 'Filter by AI' })
        .getByRole('button', { name: 'Claude', exact: true })
      await claude.focus()
      await page.keyboard.press('Enter')
      await page.getByText('Claude handles 3 of 5 items').waitFor()
      await screenshot('filter')
      await page.getByRole('button', { name: 'Map', exact: true }).click()
      assert.equal(await claude.getAttribute('aria-pressed'), 'true')
      await board(page)
      const toggle = shareSwitch(page, 'Finance classes')
      await toggle.focus()
      await page.keyboard.press('Space')
      await page
        .getByRole('heading', {
          name: 'Not everything in this stack is public',
        })
        .waitFor()
      await screenshot('share')
      await page.keyboard.press('Escape')
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute('aria-label') ===
          'Show Finance classes on your profile',
      )
      const move = page.getByRole('button', { name: 'Move Finance notes' })
      await move.focus()
      await page.keyboard.press('Enter')
      await page
        .getByRole('button', { name: 'Job search', exact: true })
        .focus()
      await page.keyboard.press('Enter')
      await page
        .getByRole('region', { name: 'Job search' })
        .getByRole('button', { name: 'Move Finance notes' })
        .waitFor()
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute('aria-label') ===
          'Move Finance notes',
      )
      assert.deepEqual(
        (await privateDoc(data.owner, 'stacks').get()).data(),
        data.coverage,
      )
    })
  }
}

test('All-public share, own profile and a second account’s private copy', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const data = await seed(`copy-${String(Date.now()).slice(-5)}`)
  // Copying needs an item in the built catalog, so the owner holds one here.
  await skill(data.owner, exampleId, 'Shared notes', 'public')
  delete data.categories.by_item[`skill:${data.skillD}`]
  await privateDoc(data.owner, 'work_categories').set(data.categories)
  const page = await browser.newPage()
  await signIn(page, data.owner.email)
  await waitForMigration(page, data)
  await shareSwitch(page, 'Shared reading').click()
  await page.getByText('Public on your profile', { exact: true }).waitFor()
  assert.deepEqual((await shares(data.owner).get()).data().stacks[0].items, [
    `skill:${exampleId}`,
  ])
  await page.goto(`${preview}/me`)
  await page
    .getByRole('heading', { name: 'Shared reading', exact: true })
    .waitFor()
  const other = await browser.newPage()
  await signIn(other, data.visitor.email)
  await other.goto(`${preview}/u/${data.owner.handle}`)
  await other.getByRole('tab', { name: /Stacks/ }).click()
  await other.getByRole('button', { name: 'Copy to my stacks' }).click()
  await other.getByText(/Copied as Shared reading\./).waitFor()
  const copy = (await privateDoc(data.visitor, 'work_categories').get()).data()
  assert.equal(copy.categories[0].name, 'Shared reading')
  const [key] = Object.keys(copy.by_item)
  assert.ok(key.startsWith(`skill:${exampleId}-`))
  assert.equal(
    (await db.doc(`skills/${key.slice(6)}`).get()).get('visibility'),
    'private',
  )
  assert.deepEqual(
    (await privateDoc(data.visitor, 'stacks').get()).get('placements'),
    {},
  )
})

test('Cancel after one preview, then publish all with their own addresses', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const data = await seed(`cancel-${String(Date.now()).slice(-5)}`)
  const page = await browser.newPage()
  await signIn(page, data.owner.email)
  await waitForMigration(page, data)
  const first = `finance-public-${data.skillA.split('-').at(-1)}`
  const second = `reading-public-${data.skillA.split('-').at(-1)}`
  await start(page)
  await review(page, first)
  await page.getByRole('heading', { name: /2 of 2/ }).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('alert').filter({ hasText: 'stopped sharing' }).waitFor()
  assert.equal((await db.doc(`skills/${first}`).get()).exists, false)
  assert.equal(
    (await db.doc(`skills/${data.skillA}`).get()).get('visibility'),
    'private',
  )
  await page.getByRole('button', { name: 'Close', exact: true }).last().click()
  await start(page)
  await review(page, first)
  await review(page, second)
  await page.getByText('Public on your profile', { exact: true }).waitFor()
  const published = (await shares(data.owner).get()).data().stacks[0]
  assert.deepEqual(published.pending, [`skill:${first}`, `skill:${second}`])
  assert.equal(
    (await db.doc(`skills/${first}`).get()).get('review_status'),
    'pending',
  )
  await db.doc(`skills/${first}`).update({ review_status: 'rejected' })
  await page.reload()
  await page
    .getByText(
      /went back to private because Finance notes was turned down in review/,
    )
    .waitFor()
  assert.deepEqual((await shares(data.owner).get()).data().stacks, [])
})

test('A synthetic blocked key stops the entire review, including a drop into a shared stack', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const data = await seed(`block-${String(Date.now()).slice(-5)}`)
  const fakeCredentialMarker = ['-----BEGIN', 'PRIVATE KEY-----'].join(' ')
  await skill(
    data.owner,
    data.skillC,
    'Job checklist',
    'private',
    `${fakeCredentialMarker}\nExample text only.`,
  )
  const page = await browser.newPage()
  await signIn(page, data.owner.email)
  await waitForMigration(page, data)
  await shareSwitch(page, 'Shared reading').click()
  await page.getByText('Public on your profile', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Move Job checklist' }).click()
  await page
    .getByRole('button', { name: 'Shared reading', exact: true })
    .click()
  await page.getByRole('button', { name: 'Make all public' }).click()
  await page.getByRole('button', { name: 'Review item' }).click()
  await page
    .getByRole('heading', { name: 'Remove this before sharing' })
    .waitFor()
  assert.equal(
    await page
      .getByRole('button', { name: 'Confirm and publish' })
      .isDisabled(),
    true,
  )
  await page.keyboard.press('Escape')
  await page
    .getByText('Job checklist stopped sharing. No items were changed.')
    .waitFor()
  assert.equal(
    (await db.doc(`skills/${data.skillC}`).get()).get('visibility'),
    'private',
  )
  assert.equal(
    (await privateDoc(data.owner, 'work_categories').get()).get('by_item')[
      `skill:${data.skillC}`
    ],
    undefined,
  )
})

test('A council’s private members are checked first; a write failure reports what went through', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const stamp = String(Date.now()).slice(-5)
  const data = await seed(`partial-${stamp}`)
  const page = await browser.newPage()
  await signIn(page, data.owner.email)
  await waitForMigration(page, data)
  await start(page, 'Job search')
  const first = `private-member-first-${stamp}`
  const second = `private-member-second-${stamp}`
  const council = `desk-public-${stamp}`
  const emulator = (url) => url.host === '127.0.0.1:8080'
  let denied = false
  const writeRequests = new Set()
  await page.route(emulator, (route) => {
    const request = route.request()
    const text = request.postData() ?? ''
    let body = text
    try {
      body = decodeURIComponent(text)
    } catch {
      // Keep the original body if it is already JSON.
    }
    if (request.method() === 'POST')
      writeRequests.add(new URL(request.url()).pathname.split('/').at(-1))
    if (
      body.includes(`/skills/${second}`) &&
      /"writes"|"update"/.test(body) &&
      /"public"/.test(body)
    ) {
      denied = true
      return route.fulfill({
        status: 403,
        json: {
          error: {
            code: 403,
            status: 'PERMISSION_DENIED',
            message: 'Simulated failure for a practice write.',
          },
        },
      })
    }
    return route.continue()
  })
  await page.getByRole('heading', { name: /1 of 3/ }).waitFor()
  await review(page, first)
  await page.getByRole('heading', { name: /2 of 3/ }).waitFor()
  await review(page, second)
  await page.getByRole('heading', { name: /3 of 3/ }).waitFor()
  await review(page, council)
  await page
    .getByText(/Submitted for public review: Finance notes/)
    .waitFor()
    .catch((error) => {
      throw new Error(
        `Expected a partial failure. Observed emulator operations: ${[...writeRequests].join(', ')}. Write denied: ${denied}.`,
        { cause: error },
      )
    })
  await page.getByRole('button', { name: 'Try again' }).waitFor()
  assert.equal(
    (await db.doc(`skills/${first}`).get()).get('visibility'),
    'public',
  )
  assert.equal((await db.doc(`skills/${second}`).get()).exists, false)
  assert.equal(
    (await db.doc(`councils/${data.council}`).get()).get('visibility'),
    'private',
  )
  assert.deepEqual((await shares(data.owner).get()).data().stacks, [])
  await page.unroute(emulator)
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByRole('button', { name: 'Make all public' }).click()
  await review(page, second)
  await review(page, council)
  await page.getByText('Public on your profile', { exact: true }).waitFor()
  const saved = (await db.doc(`councils/${council}`).get()).data()
  assert.equal(saved.visibility, 'public')
  assert.deepEqual(
    saved.members.map(({ ref }) => ref.id),
    [first, second],
  )
  const covered = (await privateDoc(data.owner, 'stacks').get()).get(
    'placements',
  )
  assert.deepEqual(covered[`council:${council}`].members, {
    [`skill:${first}`]: 'claude',
    [`skill:${second}`]: 'chatgpt',
  })
})

const noStack = (page) =>
  page.getByRole('region', { name: 'No stack', exact: true })
const moveCard = (page, name) =>
  page.getByRole('button', { name: `Move ${name}`, exact: true })
const hideFromStacks = (page) =>
  page.getByRole('button', { name: 'Hide from Stacks', exact: true })

async function openHideFromMove(page, name) {
  await moveCard(page, name).press('Enter')
  await hideFromStacks(page).press('Enter')
}

async function confirmHide(page, count) {
  const dialog = page.getByRole('dialog')
  await dialog
    .getByRole('heading', {
      name: `Hide ${count} ${count === 1 ? 'item' : 'items'} from Stacks?`,
    })
    .waitFor()
  await dialog
    .getByText('Your AIs can still use them.', { exact: false })
    .waitFor()
  const confirm = dialog.getByRole('button', {
    name: count === 1 ? 'Hide item' : `Hide ${count} items`,
    exact: true,
  })
  await confirm.press('Enter')
  await dialog.waitFor({ state: 'hidden' })
}

for (const [mode, theme] of [
  ['light', 't1'],
  ['dark', 't5'],
]) {
  test(`Hide, undo and restore with the keyboard at 375px in ${mode}`, async (t) => {
    const browser = await launch()
    t.after(() => browser.close())
    const suffix = `hide-${mode}-${String(Date.now()).slice(-6)}`
    const data = await seed(suffix)
    await Promise.all([
      skill(data.owner, `spare-${suffix}`, 'Spare checklist'),
      skill(data.owner, `archive-${suffix}`, 'Archive notes'),
    ])
    const page = await browser.newPage({
      viewport: { width: 375, height: 812 },
      reducedMotion: 'reduce',
    })
    await page.addInitScript(
      (id) => localStorage.setItem('agentlemon.theme', id),
      theme,
    )
    await signIn(page, data.owner.email)
    await waitForMigration(page, data)
    async function shot(name) {
      if (!process.env.AGENTLEMON_HIDE_SHOTS) return
      const folder = process.env.AGENTLEMON_HIDE_SHOTS
      await mkdir(folder, { recursive: true })
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: `${folder}/${name}-375-${mode}.png` })
    }

    await page
      .getByRole('group', { name: 'Filter by AI' })
      .getByRole('button', { name: 'Claude', exact: true })
      .press('Enter')
    await page
      .getByText('Claude handles 3 of 7 items', { exact: true })
      .waitFor()
    await openHideFromMove(page, 'Job checklist')
    await page.getByRole('button', { name: 'Cancel', exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute('aria-label') ===
        'Move Job checklist',
    )
    await openHideFromMove(page, 'Job checklist')
    // Tab from the confirmation's Cancel button to the action.
    await page.getByRole('button', { name: 'Cancel', exact: true }).waitFor()
    await page.waitForFunction(
      () => document.activeElement?.textContent?.trim() === 'Cancel',
    )
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await page
      .getByText('Claude handles 3 of 6 items, 1 hidden', { exact: true })
      .waitFor()
    await page.waitForFunction(
      () => document.activeElement?.textContent?.trim() === 'Undo',
    )
    for (const view of ['Constellation', 'Map']) {
      await page.getByRole('button', { name: view, exact: true }).press('Enter')
      const graph = page.getByRole('region', {
        name: `${view} view of your items`,
      })
      assert.equal(
        await graph.getByRole('button', { name: /^Finance notes,/ }).count(),
        1,
      )
      assert.equal(
        await graph.getByRole('button', { name: /^Job checklist,/ }).count(),
        0,
      )
    }
    await page
      .getByRole('button', { name: 'Board', exact: true })
      .press('Enter')
    await page.getByRole('button', { name: 'Undo', exact: true }).press('Enter')
    await noStack(page)
      .getByRole('button', { name: 'Move Job checklist', exact: true })
      .waitFor()
    assert.equal(
      await page.getByRole('button', { name: /^Hidden \(/ }).count(),
      0,
    )

    await page
      .getByRole('group', { name: 'Filter by AI' })
      .getByRole('button', { name: 'All', exact: true })
      .press('Enter')
    await noStack(page)
      .getByRole('checkbox', { name: 'Select Job checklist', exact: true })
      .press('Space')
    await noStack(page)
      .getByRole('checkbox', { name: 'Select Spare checklist', exact: true })
      .press('Space')
    const hideSelected = noStack(page).getByRole('button', {
      name: 'Hide selected (2)',
      exact: true,
    })
    await hideSelected.scrollIntoViewIfNeeded()
    await shot('board')
    await hideSelected.press('Enter')
    await confirmHide(page, 2)
    await noStack(page)
      .getByRole('button', { name: 'Move Archive notes', exact: true })
      .waitFor()
    assert.equal(await moveCard(page, 'Job checklist').count(), 0)
    assert.equal(await moveCard(page, 'Spare checklist').count(), 0)

    await page
      .getByRole('button', { name: 'Hidden (2)', exact: true })
      .press('Enter')
    const list = page.getByRole('dialog', { name: 'Hidden (2)', exact: true })
    await list.getByRole('button', { name: 'Show all', exact: true }).waitFor()
    await shot('hidden-list')
    await list
      .getByRole('button', { name: 'Show Job checklist again', exact: true })
      .press('Enter')
    const remaining = page.getByRole('dialog', {
      name: 'Hidden (1)',
      exact: true,
    })
    await remaining
      .getByRole('button', { name: 'Show Spare checklist again', exact: true })
      .waitFor()
    assert.equal(
      await remaining
        .getByRole('button', { name: 'Show Job checklist again', exact: true })
        .count(),
      0,
    )
    await page
      .getByRole('button', { name: 'Show all', exact: true })
      .press('Enter')
    await noStack(page)
      .getByRole('button', { name: 'Move Spare checklist', exact: true })
      .waitFor()
    await page
      .getByRole('button', { name: /^Hidden \(/ })
      .waitFor({ state: 'detached' })

    await noStack(page)
      .getByRole('button', { name: 'Hide all', exact: true })
      .press('Enter')
    await page
      .getByRole('dialog', { name: 'Hide 3 items from Stacks?' })
      .waitFor()
    await shot('hide-confirmation')
    await skill(data.owner, `new-${suffix}`, 'Saved later')
    await confirmHide(page, 3)
    await page
      .getByRole('button', { name: 'Hidden (3)', exact: true })
      .waitFor()
    await page.reload()
    await noStack(page)
      .getByRole('button', { name: 'Move Saved later', exact: true })
      .waitFor()
    await page.getByText('5 items, 3 hidden', { exact: true }).waitFor()
    assert.deepEqual(
      (await privateDoc(data.owner, 'stacks').get()).data(),
      data.coverage,
    )

    if (mode === 'light') {
      const secondDevice = await browser.newPage()
      await signIn(secondDevice, data.owner.email)
      await secondDevice
        .getByRole('button', { name: 'Hidden (3)', exact: true })
        .waitFor()
      await noStack(secondDevice)
        .getByRole('button', { name: 'Move Saved later', exact: true })
        .waitFor()
    }
  })
}

async function waitForSharedItems(owner, name, expected) {
  for (let attempt = 0; attempt < 35; attempt++) {
    const stack = (await shares(owner).get())
      .get('stacks')
      ?.find((row) => row.name === name)
    if (stack && JSON.stringify(stack.items) === JSON.stringify(expected))
      return
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  assert.fail('The shared stack did not update to the expected items.')
}

test('Hiding from a shared stack warns first and Undo restores its shared card', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const data = await seed(`hide-share-${String(Date.now()).slice(-6)}`)
  const page = await browser.newPage()
  await signIn(page, data.owner.email)
  await waitForMigration(page, data)
  const pins = privateDoc(data.owner, 'stack_pins')
  const originalPins = (await pins.get()).data()
  await shareSwitch(page, 'Shared reading').click()
  await waitForSharedItems(data.owner, 'Shared reading', [
    `skill:${data.skillD}`,
  ])
  const shared = page.getByRole('region', {
    name: 'Shared reading',
    exact: true,
  })
  await shared.getByRole('button', { name: /^Shared notes/ }).press('Enter')
  await hideFromStacks(page).press('Enter')
  await page
    .getByRole('dialog')
    .getByText(/remove this item from the shared stack Shared reading/)
    .waitFor()
  await confirmHide(page, 1)
  await waitForSharedItems(data.owner, 'Shared reading', [])
  assert.deepEqual((await pins.get()).data(), originalPins)
  assert.equal(
    await shareSwitch(page, 'Shared reading').getAttribute('aria-checked'),
    'true',
  )
  await page.getByRole('button', { name: 'Undo', exact: true }).press('Enter')
  await shared
    .getByRole('button', { name: 'Move Shared notes', exact: true })
    .waitFor()
  await waitForSharedItems(data.owner, 'Shared reading', [
    `skill:${data.skillD}`,
  ])
})

test('A hidden skill stays hidden when its public web address changes', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const suffix = String(Date.now()).slice(-6)
  const data = await seed(`hide-address-${suffix}`)
  const page = await browser.newPage()
  await signIn(page, data.owner.email)
  await waitForMigration(page, data)
  await openHideFromMove(page, 'Finance notes')
  await confirmHide(page, 1)
  const newId = `published-practice-notes-${suffix}`
  await page.goto(`${preview}/skills/new?edit=${data.skillA}`)
  await page.getByRole('radio', { name: /^Public Everyone/ }).check()
  await page.getByRole('textbox', { name: 'Public web address' }).fill(newId)
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await page.waitForURL((url) => url.searchParams.get('edit') === newId)
  assert.equal((await db.doc(`skills/${data.skillA}`).get()).exists, false)
  assert.equal(
    (await db.doc(`skills/${newId}`).get()).get('visibility'),
    'public',
  )
  await page.goto(`${preview}/stacks?layout=board`)
  await page
    .getByRole('button', { name: 'Hidden (1)', exact: true })
    .press('Enter')
  assert.equal(await moveCard(page, 'Finance notes').count(), 0)
  await page
    .getByRole('button', { name: 'Show Finance notes again', exact: true })
    .press('Enter')
  await noStack(page)
    .getByRole('button', { name: 'Move Finance notes', exact: true })
    .waitFor()
  const coverage = (await privateDoc(data.owner, 'stacks').get()).get(
    'placements',
  )
  assert.deepEqual(coverage[`skill:${newId}`].stacks, ['claude'])
})

test('Old bookmarks leave Stacks and shared stacks without erasing the list', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const data = await seed(`bookmark-${String(Date.now()).slice(-5)}`)
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  await signIn(page, data.owner.email)
  await waitForMigration(page, data)
  const pins = privateDoc(data.owner, 'stack_pins')
  const originalPins = (await pins.get()).data()
  // A share made before this change, still listing the bookmark.
  await shares(data.owner).set({
    stacks: [
      {
        id: 'work:c3',
        name: 'Shared reading',
        app: 'other',
        color: 'teal',
        items: [`skill:${exampleId}`, `skill:${data.skillD}`],
      },
    ],
    updated_at: FieldValue.serverTimestamp(),
  })
  await page.reload()
  await board(page)
  await waitForSharedItems(data.owner, 'Shared reading', [
    `skill:${data.skillD}`,
  ])
  assert.equal(await page.getByText('Binomial option pricing').count(), 0)
  assert.equal(
    await shareSwitch(page, 'Shared reading').getAttribute('aria-checked'),
    'true',
  )
  await page.goto(`${preview}/stacks/claude`)
  await page.getByRole('heading', { name: 'Claude', exact: true }).waitFor()
  assert.equal(await page.getByText('Binomial option pricing').count(), 0)
  assert.deepEqual((await pins.get()).data(), originalPins)
})

test('Deleting an item leaves its stack shared', async (t) => {
  const browser = await launch()
  t.after(() => browser.close())
  const data = await seed(`delete-${String(Date.now()).slice(-5)}`)
  await skill(data.owner, data.skillA, 'Finance notes', 'public')
  await skill(data.owner, data.skillB, 'Reading list', 'public')
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  await signIn(page, data.owner.email)
  await waitForMigration(page, data)
  await board(page)
  const items = async () =>
    (await shares(data.owner).get()).data().stacks[0]?.items
  await shareSwitch(page, 'Finance classes').click()
  await until(async () => (await items())?.length === 2)
  await db.doc(`skills/${data.skillB}`).delete()
  await page.reload()
  await board(page)
  await until(async () => (await items())?.length === 1)
  assert.deepEqual(await items(), [`skill:${data.skillA}`])
  assert.equal(
    await shareSwitch(page, 'Finance classes').getAttribute('aria-checked'),
    'true',
  )
})

async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  assert.fail('The share did not reach the expected state.')
}
