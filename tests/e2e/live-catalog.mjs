// Run against the emulator preview with Auth and Firestore emulators running.
// Items approved after the catalog was built show up on a fresh page, with
// their own page, without a rebuild, for signed-in people; pending, held and
// invalid ones do not, and signed-out visitors keep the static copy and read
// nothing from Firestore.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { termsSaved } from './signedIn.mjs'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'
const shots = process.env.AGENTLEMON_SHOTS || ''
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId: 'demo-agentlemon' })
const db = getFirestore(app)
const accounts = getAuth(app)
const catalog = JSON.parse(readFileSync('dist/catalog.json', 'utf8'))
const seedAgent = Array.isArray(catalog) ? catalog[0] : catalog.agents[0]
const seedSkills = JSON.parse(readFileSync('dist/skills.json', 'utf8')).skills
const seedSkill = seedSkills[0]
const seedFull = (skill) =>
  JSON.parse(
    readFileSync(`dist/skills/${skill.id}/${skill.version}.json`, 'utf8'),
  )

const author = (uid, handle) => ({
  uid,
  name: handle,
  handle,
  verified: false,
})
const skillText = (name, description) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nFresh instructions from the live copy.\n`
function skillDoc(id, uid, handle, status, description) {
  return {
    skill_schema_version: 1,
    visibility: 'public',
    id,
    version: '1.0.0',
    name: id,
    title: `Live ${id}`,
    description,
    author: author(uid, handle),
    tags: ['live-test'],
    files: [
      {
        path: 'SKILL.md',
        kind: 'instructions',
        content: skillText(id, description),
      },
    ],
    stats: {
      updated_at: new Date().toISOString(),
      thumbs_up: 0,
      thumbs_down: 0,
    },
    owner_uid: uid,
    review_status: status,
  }
}

for (const width of [1440, 375]) {
  test(`New and edited items show up without a rebuild, ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const stamp = String(Date.now()).slice(-7)
    const fresh = `fresh-skill-${stamp}`
    const waiting = `waiting-skill-${stamp}`
    const held = `held-skill-${stamp}`
    const agentId = `fresh-agent-${stamp}`
    const uid = `uid-${stamp}`
    const viewport = { width, height: 900 }
    const handle = `reader-${stamp}`
    await accounts.createUser({
      email: `${handle}@example.com`,
      password: 'a-practice-password',
      emailVerified: true,
    })
    // One signed-in browser profile shared by the "open" pages below.
    const signedIn = await browser.newContext({ viewport })
    const first = await signedIn.newPage()
    await first.addInitScript(() =>
      localStorage.setItem('agentlemon.firstVisit.seen', '1'),
    )
    await first.goto(`${preview}/skills/new`)
    await first.getByRole('checkbox').check()
    await first.locator('input[type=email]').fill(`${handle}@example.com`)
    await first.locator('input[type=password]').fill('a-practice-password')
    await first.locator('button[type=submit]').click()
    await first.locator('input[type=email]').waitFor({ state: 'detached' })
    await termsSaved(first)
    const open = async (path) => {
      const page = await signedIn.newPage()
      await page.addInitScript(() =>
        localStorage.setItem('agentlemon.firstVisit.seen', '1'),
      )
      await page.goto(`${preview}${path}`)
      return page
    }

    // A skill waiting for review, one that was live and then held, and an
    // approved copy of a catalog skill whose description was edited.
    await db
      .doc(`skills/${waiting}`)
      .set(skillDoc(waiting, uid, 'liveauthor', 'pending', 'Still waiting.'))
    await db
      .doc(`skills/${held}`)
      .set(skillDoc(held, uid, 'liveauthor', 'approved', 'Held after reports.'))
    const before = await open('/skills')
    await before.getByText(`Live ${held}`).first().waitFor({ timeout: 10000 })
    // Each open page keeps live Firestore connections, and the browser allows
    // only a few per host, so finished pages are closed as we go.
    await first.close()
    await before.close()
    await db.doc(`skills/${held}`).update({ review_status: 'pending' })

    // The review job approves one skill and the edit; one new agent goes live.
    await db
      .doc(`skills/${fresh}`)
      .set(
        skillDoc(
          fresh,
          uid,
          'liveauthor',
          'approved',
          'Brand new and approved.',
        ),
      )
    const edited = {
      ...skillDoc(
        seedSkill.id,
        seedSkill.author.uid,
        seedSkill.author.handle,
        'approved',
        'EDITED description from the live copy.',
      ),
      version: '9.9.9',
      name: seedSkill.name,
      author: seedSkill.author,
      tags: seedSkill.tags,
    }
    delete edited.title
    await db.doc(`skills/${seedSkill.id}`).set(edited)
    // Two more seed skills at their own version: one republished unchanged (its
    // Verified badge must stay), one with a same-length change to a file under
    // the same version number (must show Pending).
    const [same, tweaked] = [seedSkills[1], seedSkills[2]]
    const record = (skill) => ({
      ...seedFull(skill),
      owner_uid: skill.author.uid,
      review_status: 'approved',
      stats: {
        updated_at: new Date().toISOString(),
        thumbs_up: 0,
        thumbs_down: 0,
      },
    })
    await db.doc(`skills/${same.id}`).set(record(same))
    const changedRecord = record(tweaked)
    const file0 = changedRecord.files[0]
    file0.content = file0.content.replace(/[a-z](?=[^a-z]*$)/, (c) =>
      c === 'q' ? 'z' : 'q',
    )
    await db.doc(`skills/${tweaked.id}`).set(changedRecord)
    const { schema_version, ...rest } = seedAgent
    await db.doc(`agents/${agentId}`).set({
      schema_version,
      ...rest,
      id: agentId,
      name: `Live ${agentId}`,
      author: author(uid, 'liveauthor'),
      owner_uid: uid,
      review_status: 'approved',
      visibility: 'public',
      shared_with: [],
      stats: { stars: 0, views: 0, updated_at: new Date().toISOString() },
    })

    // A new window: the list shows the new skill and the edit, not the others.
    const list = await open('/skills')
    await list.getByText(`Live ${fresh}`).first().waitFor({ timeout: 10000 })
    await list
      .getByText('EDITED description from the live copy.')
      .first()
      .waitFor({ timeout: 10000 })
    // The edit is newer than the review file, so it must not show Verified.
    const badge = await list
      .getByText('EDITED description from the live copy.')
      .first()
      .evaluate((el) => {
        for (let n = el; n; n = n.parentElement) {
          const m = n.innerText.match(/Pending verification|Verified/)
          if (m) return m[0]
        }
        return ''
      })
    assert.equal(badge, 'Pending verification')
    const badgeOf = (page, text) =>
      page
        .getByText(text)
        .first()
        .evaluate((el) => {
          for (let n = el; n; n = n.parentElement) {
            const m = n.innerText.match(/Pending verification|Verified/)
            if (m) return m[0]
          }
          return ''
        })
    assert.equal(await badgeOf(list, same.description), 'Verified')
    assert.equal(
      await badgeOf(list, tweaked.description),
      'Pending verification',
    )
    assert.equal(await list.getByText(`Live ${waiting}`).count(), 0)
    assert.equal(await list.getByText(`Live ${held}`).count(), 0)
    if (shots)
      await list.screenshot({
        path: `${shots}/list-${width}.png`,
        fullPage: true,
      })

    await list.close()
    // Its own page opens from a cold start, files included.
    const page = await open(`/skills/${fresh}`)
    await page
      .getByRole('heading', { name: `Live ${fresh}` })
      .waitFor({ timeout: 10000 })
    await page.getByText('Brand new and approved.').first().waitFor()
    if (shots)
      await page.screenshot({
        path: `${shots}/page-${width}.png`,
        fullPage: true,
      })
    // Save works before the rebuild has made a static copy of the skill.
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    const menu = page.getByRole('group', { name: 'Save this skill' })
    await menu.getByRole('button', { name: 'Save', exact: true }).click()
    const done = page.getByRole('button', { name: 'Saved', exact: true })
    const refused = page.getByText('(root)')
    await done.or(refused).first().waitFor({ timeout: 20000 })
    if (shots) await page.screenshot({ path: `${shots}/save-${width}.png` })
    assert.equal(await refused.count(), 0, await page.innerText('main'))
    const reader = (await accounts.getUserByEmail(`${handle}@example.com`)).uid
    const copies = await db
      .collection('skills')
      .where('owner_uid', '==', reader)
      .get()
    assert.equal(copies.size, 1)
    assert.equal(copies.docs[0].data().visibility, 'private')
    // A skill that is not approved has no page.
    const hidden = await open(`/skills/${held}`)
    await hidden.getByText('Skill not found').waitFor({ timeout: 10000 })
    await page.close()
    await hidden.close()

    // Agents: in the list and with their own card.
    const agents = await open('/agents')
    await agents
      .getByText(`Live ${agentId}`)
      .first()
      .waitFor({ timeout: 10000 })
    if (shots)
      await agents.screenshot({
        path: `${shots}/agents-${width}.png`,
        fullPage: true,
      })
    await agents.close()
    const card = await open(`/agents/${agentId}`)
    await card
      .getByRole('dialog')
      .getByRole('heading', { name: `Live ${agentId}` })
      .waitFor({ timeout: 10000 })
    const dialog = card.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await dialog
      .getByRole('group', { name: 'Save this agent' })
      .getByRole('button', { name: 'Save', exact: true })
      .click()
    await dialog
      .getByRole('button', { name: 'Saved', exact: true })
      .waitFor({ timeout: 20000 })
    if (shots)
      await card.screenshot({ path: `${shots}/agent-save-${width}.png` })
    await card.close()

    // Search finds it too.
    const search = await open(`/search?q=${fresh}`)
    await search.getByText(`Live ${fresh}`).first().waitFor({ timeout: 10000 })
    await search.close()

    // A signed-out visitor sees the static copies only and reads nothing live.
    const outContext = await browser.newContext({ viewport })
    const firestoreCalls = []
    outContext.on('request', (r) => {
      if (/:8080|firestore\.googleapis/.test(r.url()))
        firestoreCalls.push(r.url())
    })
    const out = async (path) => {
      const page = await outContext.newPage()
      await page.addInitScript(() =>
        localStorage.setItem('agentlemon.firstVisit.seen', '1'),
      )
      await page.goto(`${preview}${path}`)
      return page
    }
    const outList = await out('/skills')
    await outList
      .getByRole('heading', { name: /skills/i })
      .first()
      .waitFor()
    await outList.waitForTimeout(3000)
    assert.equal(await outList.getByText(`Live ${fresh}`).count(), 0)
    assert.equal(
      await outList.getByText('EDITED description from the live copy.').count(),
      0,
    )
    if (shots)
      await outList.screenshot({
        path: `${shots}/signed-out-list-${width}.png`,
        fullPage: true,
      })
    const outPage = await out(`/skills/${fresh}`)
    await outPage.getByText('Skill not found').waitFor({ timeout: 10000 })
    const outSearch = await out(`/search?q=${fresh}`)
    await outSearch.waitForTimeout(3000)
    assert.equal(await outSearch.getByText(`Live ${fresh}`).count(), 0)
    assert.deepEqual(firestoreCalls, [])
  })
}
