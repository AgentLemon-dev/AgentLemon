// Run with tsx against the emulator preview with Auth and Firestore emulators running.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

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

for (const width of [1440, 375]) {
  test(`Member rules at ${width}px`, async (t) => {
    const domain = `rules-${width}-${Date.now()}.example`
    const org = db.collection('enterprise_orgs').doc(domain)
    await org.set({ name: 'Acme' })
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const errors = []

    async function person(name, role) {
      const email = `${name}@${domain}`
      const { uid } = await accounts.createUser({
        email,
        password,
        emailVerified: true,
      })
      const handle = `${name}-${uid.slice(0, 8).toLowerCase()}`
      await db.doc(`users/${uid}`).set({
        handle,
        display_name: name,
        avatar_url: null,
        created_at: new Date(),
      })
      await db.doc(`handles/${handle}`).set({ uid })
      await org
        .collection('members')
        .doc(uid)
        .set({ role, active: true, email })
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        deviceScaleFactor: 2,
      })
      const page = await context.newPage()
      page.setDefaultTimeout(12000)
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('dialog', (dialog) => dialog.accept())
      await page.addInitScript((id) => {
        localStorage.setItem(
          'agentlemon.profile.' + id,
          JSON.stringify({ welcomed: true }),
        )
      }, uid)
      await page.goto(preview + '/enterprise?workspace')
      await page
        .getByRole('main')
        .getByRole('button', { name: 'Sign in', exact: true })
        .click()
      const dialog = page.getByRole('dialog')
      await dialog.getByLabel('Email').fill(email)
      await dialog.getByLabel('Password', { exact: true }).fill(password)
      await dialog.locator('form button[type=submit]').click()
      return { uid, email, handle, page }
    }
    const shot = (page, name, fullPage = false) =>
      shots &&
      page.screenshot({ path: `${shots}/${name}-${width}.png`, fullPage })

    const boss = await person('boss', 'admin')
    const mel = await person('mel', 'member')
    const off =
      'Your company has this turned off. Please contact your administrator.'

    await db.doc(`councils/live-${mel.uid.toLowerCase()}`).set({
      name: 'Launch plan council',
      owner_uid: mel.uid,
      visibility: 'public',
      review_status: 'approved',
    })

    // The administrator's screen.
    await boss.page.getByRole('link', { name: /Member rules/ }).waitFor()
    await shot(boss.page, 'home', true)
    // Every card is plain at rest and takes the accent color under the pointer.
    for (const name of [/Company library/, /Employee access/, /Member rules/]) {
      const card = boss.page.getByRole('link', { name })
      const painted = (color) =>
        card.evaluate(async (element, color) => {
          await Promise.all(element.getAnimations().map((a) => a.finished))
          const probe = document.createElement('i')
          probe.style.backgroundColor = `var(${color})`
          element.append(probe)
          const wanted = getComputedStyle(probe).backgroundColor
          probe.remove()
          return getComputedStyle(element).backgroundColor === wanted
        }, color)
      await boss.page.mouse.move(0, 0)
      assert.ok(await painted('--lm-surface'), `${name} at rest`)
      await card.hover()
      assert.ok(await painted('--lm-accent'), `${name} under the pointer`)
      await shot(boss.page, `hover-${name.source.split(' ')[0]}`, true)
    }
    await boss.page.getByRole('link', { name: /Member rules/ }).click()
    const rule = (name) => boss.page.getByRole('switch', { name, exact: true })
    const flip = async (name, on) => {
      await rule(name).click()
      await boss.page
        .getByText(`${name}: ${on ? 'on' : 'off'} for members.`)
        .waitFor()
      assert.equal(await rule(name).getAttribute('aria-checked'), String(on))
    }
    await rule('Vote').waitFor()
    assert.equal(await boss.page.getByRole('switch').count(), 14)

    // The member starts with everything, and a page that is already open
    // changes when a switch does.
    await mel.page.goto(preview + '/skills')
    const main = mel.page.getByRole('main')
    const page = (path) => mel.page.goto(preview + path)
    await main.getByRole('heading', { level: 1 }).waitFor()
    await main.getByText(off).waitFor({ state: 'detached' })
    await flip('Browse and download public items', false)
    await main.getByText(off).waitFor()
    await shot(mel.page, 'blocked-browse')
    for (const path of ['/', '/agents', '/councils', '/search']) {
      await page(path)
      await main.getByText(off).waitFor()
    }
    // The administrator is exempt.
    const own = await boss.page.context().newPage()
    await own.goto(preview + '/skills')
    await own.getByRole('main').getByRole('heading', { level: 1 }).waitFor()
    await own.waitForTimeout(1500)
    assert.equal(await own.getByText(off).count(), 0)
    await own.close()
    await flip('Browse and download public items', true)

    await flip('Publish publicly', false)
    await page('/skills/new')
    const choice = main.locator('label', { hasText: 'Public' }).last()
    await choice.getByText(off).waitFor()
    assert.ok(await choice.getByRole('radio').isDisabled())
    await choice.scrollIntoViewIfNeeded()
    await shot(mel.page, 'blocked-publish')

    await flip('Save and create items', false)
    await main.getByText(off).first().waitFor()
    assert.equal(await main.getByRole('radio').count(), 0)
    await flip('Use stacks', false)
    await page('/stacks')
    await main.getByText(off).waitFor()
    await flip('Open rooms', false)
    await page('/rooms')
    await main.getByText(off).waitFor()
    await shot(mel.page, 'blocked-rooms')
    await flip('Add to the company library', false)
    await page('/enterprise?workspace=library')
    await main.getByText(off).waitFor()
    assert.equal(
      await main.getByRole('button', { name: 'Add an agent or skill' }).count(),
      0,
    )
    // An item from before files had their own document.
    await org
      .collection('items')
      .doc('older')
      .set({
        name: 'Older helper',
        description: '',
        category: 'Finance',
        kind: 'agent',
        filename: 'older.md',
        file: Buffer.from('older file'),
        owner: boss.uid,
        creator: boss.email,
        createdAt: new Date(),
      })
    const download = main.getByRole('button', { name: 'Download Older helper' })
    await main.getByRole('button', { name: 'Refresh library' }).click()
    await download.waitFor()
    await flip('Download from the company library', false)
    await download.waitFor({ state: 'detached' })
    await main.getByText('Older helper').waitFor()
    await main.getByText('Downloads:').waitFor()
    assert.equal(
      (await org.collection('items').doc('older').get()).get('file'),
      undefined,
    )
    await shot(mel.page, 'blocked-library')
    await flip('Download from the company library', true)
    const [saved] = await Promise.all([
      mel.page.waitForEvent('download'),
      download.click(),
    ])
    assert.equal(saved.suggestedFilename(), 'older.md')
    await flip('Connect AI apps', false)
    await flip('Edit their profile', false)
    await page('/settings')
    await main.getByText(off).first().waitFor()

    // Different rules for one person.
    const chooser = boss.page.getByLabel('Rules for')
    await chooser.selectOption({ label: mel.email })
    await rule('Use stacks').click()
    await boss.page.getByText(`Use stacks: on for ${mel.email}.`).waitFor()
    await boss.page
      .getByText('Different from everyone, who has this off.')
      .waitFor()
    await shot(boss.page, 'rules-person', true)
    await page('/stacks')
    await main.getByRole('heading', { level: 1 }).waitFor()
    await main.getByText(off).waitFor({ state: 'detached' })
    await rule('Use stacks').click()
    await boss.page.getByText(`Use stacks: off for ${mel.email}.`).waitFor()
    await main.getByText(off).waitFor()
    await boss.page
      .getByText(`Use stacks turned off for ${mel.email}`)
      .waitFor()
    await chooser.selectOption('')
    await rule('Use stacks').waitFor()

    // A member cannot open the rules.
    await page('/enterprise?workspace=rules')
    await mel.page.waitForURL(/workspace=library/)

    // Take-down.
    await boss.page.getByRole('button', { name: 'Show public items' }).click()
    await boss.page
      .getByRole('button', { name: 'Take down Launch plan council' })
      .click()
    await boss.page.getByText(/Launch plan council is private now/).waitFor()
    const taken = await db.doc(`councils/live-${mel.uid.toLowerCase()}`).get()
    assert.equal(taken.get('visibility'), 'private')
    assert.equal(
      await boss.page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
      true,
      'no sideways scrolling',
    )
    await boss.page.evaluate(() => window.scrollTo(0, 0))
    await shot(boss.page, 'rules', true)
    assert.deepEqual(errors, [])
  })
}
