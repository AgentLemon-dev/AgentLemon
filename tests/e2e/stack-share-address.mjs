// Run against the emulator preview with Auth and Firestore emulators running.
// Sharing a stack claims a public web address for each private item in it. The
// address offered must be one nobody holds and nobody ever deleted, for every
// kind of item.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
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
const shots = process.env.AGENTLEMON_SHOTS || ''
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const accounts = getAuth(app)
const db = getFirestore(app)
const password = 'a-practice-password'
const at = '2026-12-12T00:00:00.000Z'
const read = async (path) =>
  JSON.parse(await readFile(new URL(`../../public/${path}`, import.meta.url)))
const sampleSkill = await read('skills/binomial-option-pricing/1.0.1.json')
const sampleAgent = await read('agents/academic-paper-synthesizer/1.0.1.json')

async function person(handle) {
  const email = `${handle}@example.com`
  const { uid } = await accounts.createUser({
    email,
    password,
    emailVerified: true,
  })
  await db.doc(`users/${uid}`).set({
    handle,
    display_name: 'Practice Person',
    avatar_url: null,
    created_at: FieldValue.serverTimestamp(),
  })
  await db.doc(`handles/${handle}`).set({ uid })
  return { uid, handle, email }
}

const owned = (who, visibility) => ({
  owner_uid: who.uid,
  visibility,
  review_status: visibility === 'public' ? 'approved' : 'pending',
  author: {
    uid: who.uid,
    handle: who.handle,
    name: 'Practice Person',
    verified: false,
  },
  version: '1.0.0',
  stats: { updated_at: at },
})

const seedSkill = (who, id, title, visibility = 'private') =>
  db.doc(`skills/${id}`).set({
    ...sampleSkill,
    ...owned(who, visibility),
    id,
    name: id,
    title,
    description: 'A local test item.',
    files: [
      {
        path: 'SKILL.md',
        kind: 'instructions',
        content: `---\nname: ${id}\ndescription: A local test item.\n---\nExplain the result in plain words.\n`,
      },
    ],
  })

const seedAgent = (who, id, name) =>
  db.doc(`agents/${id}`).set({
    ...sampleAgent,
    ...owned(who, 'private'),
    stats: { updated_at: at, stars: 0, views: 0 },
    shared_with: [],
    id,
    name,
  })

const seedCouncil = (who, id, name, members) =>
  db.doc(`councils/${id}`).set({
    council_schema_version: 1,
    ...owned(who, 'private'),
    id,
    name,
    description: 'Practice council.',
    tags: ['writing'],
    instructions: 'Work together.',
    members: members.map(([kind, member], index) => ({
      ref: { kind, id: member, version: '1.0.0' },
      role: `Role ${index + 1}`,
      order: index + 1,
    })),
  })

/** What the site and the rules compute for a deleted item's address. */
const retire = (kind, id) =>
  db
    .doc(
      `retired_addresses/${createHash('sha256').update(`${kind}:${id}`).digest('hex').toUpperCase()}`,
    )
    .set({})

/** One stack named "Shared things" holding these, and one AI that has them. */
async function stackOf(who, keys) {
  await db.doc(`users/${who.uid}/private/stacks`).set({
    stacks_schema_version: 1,
    stacks: [
      {
        id: 'claude',
        name: 'Claude',
        app: 'claude',
        color: 'orange',
        capabilities: ['browse'],
      },
    ],
    rules: [],
    placements: Object.fromEntries(
      keys.map((key) => [
        key,
        { stacks: ['claude'], placed_by: 'user', updated_at: at },
      ]),
    ),
    updated_at: at,
  })
  await db.doc(`users/${who.uid}/private/work_categories`).set({
    schema_version: 1,
    categories: [{ id: 'c1', name: 'Shared things' }],
    by_item: Object.fromEntries(keys.map((key) => [key, 'c1'])),
    updated_at: at,
  })
}

async function open(t, width, who) {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
  t.after(() => browser.close())
  const page = await (
    await browser.newContext({
      viewport: { width, height: 900 },
      deviceScaleFactor: 2,
      serviceWorkers: 'block',
    })
  ).newPage()
  await page.addInitScript(() => {
    localStorage.setItem('agentlemon.firstVisit.seen', '1')
    localStorage.setItem('agentlemon.cookies', 'essential')
  })
  await page.goto(`${preview}/stacks?layout=ais`)
  await page.locator('input[type=email]').fill(who.email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('dialog').getByRole('checkbox').check()
  await page.locator('button[type=submit]').click()
  await page.locator('input[type=email]').waitFor({ state: 'detached' })
  await termsSaved(page)
  return page
}

for (const width of [375, 1440]) {
  test(`sharing a stack never offers a used web address at ${width}px`, async (t) => {
    const stamp = `${width}${String(Date.now()).slice(-6)}`
    const owner = await person(`share${stamp}`)
    const other = await person(`holder${stamp}`)
    const slug = (word) => `${word}-${stamp}`
    const title = (word) => `${word[0].toUpperCase()}${word.slice(1)} ${stamp}`
    const items = [
      // [kind, word, how the plain address is already used]
      [
        'skill',
        'public',
        () => seedSkill(other, slug('public'), 'Theirs', 'public'),
      ],
      ['skill', 'hidden', () => seedSkill(other, slug('hidden'), 'Theirs')],
      [
        'skill',
        'friends',
        () => seedSkill(other, slug('friends'), 'Theirs', 'friends'),
      ],
      ['skill', 'gone', () => retire('skill', slug('gone'))],
      ['agent', 'helper', () => retire('agent', slug('helper'))],
      ['agent', 'checker', () => seedAgent(other, slug('checker'), 'Theirs')],
      ['council', 'team', () => retire('council', slug('team'))],
    ]
    const id = (word) => `${slug(word)}-abcd`
    await Promise.all(
      items.map(async ([kind, word, use]) => {
        await use()
        if (kind === 'skill') await seedSkill(owner, id(word), title(word))
        if (kind === 'agent') await seedAgent(owner, id(word), title(word))
      }),
    )
    await seedCouncil(owner, id('team'), title('team'), [
      ['skill', id('gone')],
      ['agent', id('helper')],
    ])
    const keys = items.map(([kind, word]) => `${kind}:${id(word)}`)
    // Already shared with friends: it keeps the address it has.
    await seedSkill(owner, slug('kept'), title('kept'), 'friends')
    items.push(['skill', 'kept'])
    keys.push(`skill:${slug('kept')}`)
    await stackOf(owner, keys)
    const page = await open(t, width, owner)
    await page.getByRole('button', { name: 'Board', exact: true }).click()
    await page
      .getByRole('switch', { name: 'Show Shared things on your profile' })
      .click()
    await page.getByRole('button', { name: 'Make all public' }).click()

    const box = page.getByRole('textbox', { name: 'Public web address' })
    const reviewButton = page.getByRole('button', { name: 'Review item' })
    const confirm = page.getByRole('button', { name: 'Confirm and publish' })
    const offered = new Map()
    for (let step = 1; step <= items.length; step++) {
      await page
        .getByText(new RegExp(`^${step} of ${items.length} ·`))
        .first()
        .waitFor()
      const heading = await page
        .getByText(new RegExp(`^${step} of ${items.length} ·`))
        .first()
        .textContent()
      const word = items
        .map(([, w]) => w)
        .find((w) => heading.endsWith(title(w)))
      const expected = `${slug(word)}-${owner.handle}`.slice(0, 60)
      if (word === 'kept') {
        await page.getByText('It stays the same once').waitFor()
        const line = await page.getByRole('dialog').innerText()
        assert.ok(line.includes(`agentlemon.dev/skills/${slug(word)}`), line)
        offered.set(word, slug(word))
        await reviewButton.click()
        await confirm.click()
        continue
      }
      // The box settles on the first address nobody has used.
      await page
        .getByText(/has been used/)
        .waitFor()
        .catch(async () => {
          assert.fail(`${word}: offered ${await box.inputValue()}`)
        })
      assert.equal(await box.inputValue(), expected, word)
      if (shots && word === 'gone')
        await page.screenshot({ path: `${shots}/${width}-stack-share.png` })
      // Typing the used address by hand is refused.
      await box.fill(slug(word))
      await page.getByText(/has already been used/).waitFor()
      assert.equal(await reviewButton.isDisabled(), true, word)
      await box.fill(expected)
      offered.set(word, expected)
      await reviewButton.click()
      await confirm.click()
    }
    await page
      .getByRole('switch', {
        name: 'Show Shared things on your profile',
        checked: true,
      })
      .waitFor()
    for (const [kind, word] of items) {
      const moved = await db.doc(`${kind}s/${offered.get(word)}`).get()
      assert.equal(moved.get('owner_uid'), owner.uid, word)
      assert.equal(moved.get('visibility'), 'public', word)
    }
  })
}

test('an address taken during review stops the share before any change', async (t) => {
  const stamp = String(Date.now()).slice(-7)
  const owner = await person(`late${stamp}`)
  const other = await person(`quick${stamp}`)
  const slug = `late-notes-${stamp}`
  await seedSkill(owner, `${slug}-abcd`, `Late notes ${stamp}`)
  await stackOf(owner, [`skill:${slug}-abcd`])
  const page = await open(t, 1440, owner)
  await page.getByRole('button', { name: 'Board', exact: true }).click()
  await page
    .getByRole('switch', { name: 'Show Shared things on your profile' })
    .click()
  await page.getByRole('button', { name: 'Make all public' }).click()
  await page.getByText('Free. It will be yours').waitFor()
  await page.getByRole('button', { name: 'Review item' }).click()
  await seedSkill(other, slug, 'Theirs')
  await page.getByRole('button', { name: 'Confirm and publish' }).click()
  await page.getByText(/web address is now taken/).waitFor()
  const mine = await db.doc(`skills/${slug}-abcd`).get()
  assert.equal(mine.get('visibility'), 'private')
  // Trying again offers an address that works.
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByRole('button', { name: 'Make all public' }).click()
  await page.getByText(/has been used/).waitFor()
  const box = page.getByRole('textbox', { name: 'Public web address' })
  assert.equal(await box.inputValue(), `${slug}-${owner.handle}`)
})

for (const width of [375, 1440]) {
  test(`the upload, Studio and council boxes skip names others hold at ${width}px`, async (t) => {
    const stamp = `${width}${String(Date.now()).slice(-5)}`
    const owner = await person(`form${stamp}`)
    const other = await person(`keep${stamp}`)
    await seedSkill(other, `held-skill-${stamp}`, 'Theirs')
    await seedAgent(other, `held-agent-${stamp}`, 'Theirs')
    await seedCouncil(other, `held-team-${stamp}`, 'Theirs', [
      ['skill', 'member-1'],
      ['skill', 'member-2'],
    ])
    await seedCouncil(owner, `held-team-${stamp}-abcd`, `Held team ${stamp}`, [
      ['skill', 'member-1'],
      ['skill', 'member-2'],
    ])
    const page = await open(t, width, owner)
    const check = async (box, slug, name) => {
      await page.getByText(/has been used/).waitFor()
      assert.equal(await box.inputValue(), `${slug}-${owner.handle}`)
      const text = await page.locator('main').innerText()
      assert.ok(!text.includes('agentlemon.web.app'), name)
      if (shots) {
        await box.scrollIntoViewIfNeeded()
        await page.screenshot({ path: `${shots}/${width}-${name}.png` })
      }
    }
    await page.goto(`${preview}/skills/new`)
    await page.getByLabel('Skill name').fill(`Held skill ${stamp}`)
    await page.getByLabel('Description', { exact: true }).fill('Practice.')
    await page.getByRole('button', { name: 'Write Instructions' }).click()
    await page.getByRole('radio', { name: /^Public/ }).check()
    await check(
      page.getByRole('textbox', { name: 'Public web address' }),
      `held-skill-${stamp}`,
      'upload',
    )
    await page.goto(`${preview}/studio`)
    await page.getByLabel('Name', { exact: true }).fill(`Held agent ${stamp}`)
    await page
      .getByRole('navigation', { name: 'Studio steps' })
      .getByRole('button', { name: /Access|Publish|Share/ })
      .first()
      .click()
    await page.getByRole('radio', { name: /^Public/ }).check()
    await check(
      page.getByLabel('Public web address'),
      `held-agent-${stamp}`,
      'studio',
    )
    await page.goto(`${preview}/councils/held-team-${stamp}-abcd?mine=1`)
    await page.getByLabel('Change visibility').selectOption('friends')
    await check(
      page.locator('#council-address'),
      `held-team-${stamp}`,
      'council',
    )
  })
}
