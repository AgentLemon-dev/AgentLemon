// Run with tsx against the emulator preview with Auth and Firestore emulators running.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { verifyRegistration } from '../../scripts/enterpriseRegistrations.ts'

const { chromium } = createRequire(import.meta.url)(
  process.env.AGENTLEMON_PLAYWRIGHT || 'playwright',
)
const preview = process.env.AGENTLEMON_PREVIEW || 'http://127.0.0.1:4173'
const projectId = 'demo-agentlemon'
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099')
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080')
const app = initializeApp({ projectId })
const accounts = getAuth(app)
const db = getFirestore(app)

for (const width of [1440, 375]) {
  test(`Enterprise landing and account actions at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const domain = `company-${width}-${Date.now()}.example`
    const email = 'employee@' + domain
    const password = 'a-practice-password'
    const { uid } = await accounts.createUser({ email, password })
    const org = db.collection('enterprise_orgs').doc(domain)
    const membership = org.collection('members').doc(uid)
    const request = org.collection('requests').doc(uid)
    await page.addInitScript((id) => {
      localStorage.setItem(
        'agentlemon.profile.' + id,
        JSON.stringify({ welcomed: true }),
      )
    }, uid)

    const main = page.getByRole('main')
    const button = (name) => main.getByRole('button', { name, exact: true })
    const link = (name) => main.getByRole('link', { name, exact: true })
    const hero = main.getByRole('heading', {
      level: 1,
      name: 'A private secure library for your team’s AI agents and skills',
    })
    const sample = main.getByRole('region', { name: 'Sample company library' })
    // The landing page does not link to the demo, but its address still works.
    const demo = link('Try a demo workspace')
    const visitDemo = () => page.goto(preview + '/enterprise?demo')
    const tour = link('Take a quick tour')
    const back = link('Back to Enterprise Beta')
    const open = button('Open your workspace')
    const register = link('Register your company')
    const heading = (name) =>
      main.getByRole('heading', { level: 1, name, exact: true })
    const home = link('Back to workspace home')
    const libraryDoor = main.getByRole('link', { name: /^Company library/ })
    const accessDoor = main.getByRole('link', { name: /Employee access/ })
    const join = button('Request workspace access')
    const pending = main.getByText(
      /Waiting for your company administrator’s approval/,
    )
    async function checkLanding() {
      await hero.waitFor()
      assert.equal(await sample.getByRole('listitem').count(), 3)
      assert.equal(await sample.getByText('Skill', { exact: true }).count(), 2)
      assert.equal(await sample.getByText('Agent', { exact: true }).count(), 1)
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      )
      // Both boxes in one read: the page can still be scrolling to the top.
      const beside = await hero.evaluate((title, phone) => {
        const card = document
          .getElementById('sample-company-library')
          .closest('section')
          .getBoundingClientRect()
        const box = title.getBoundingClientRect()
        return phone ? card.top >= box.bottom : card.left >= box.right
      }, width === 375)
      assert.ok(beside)
      assert.equal(await demo.count(), 0)
      // The same buttons for every account, and nothing else to choose from.
      for (const action of [tour, register, open])
        assert.equal(await action.count(), 1)
      for (const name of [/Request workspace/, /verif/, /Continue company/])
        assert.equal(await main.getByText(name).count(), 0)
      const walkthrough = button('Book a walkthrough')
      await walkthrough.click()
      const dialog = page.getByRole('dialog', { name: 'Request a Demo' })
      await dialog.getByRole('button', { name: 'Close demo request' }).click()
      assert.ok(
        await walkthrough.evaluate((el) => el === document.activeElement),
      )
    }

    await page.goto(preview + '/enterprise')
    await main.getByText('Enterprise Beta', { exact: true }).first().waitFor()
    const notice = page.getByRole('dialog', { name: 'Enterprise Beta' })
    await notice.waitFor()
    // The first-visit pop-up is on top, so Escape closes it first.
    const welcome = page.getByRole('dialog', {
      name: 'Confused? Try AgentLemon Academy',
    })
    await welcome.waitFor()
    await page.keyboard.press('Escape')
    await welcome.waitFor({ state: 'detached' })
    assert.equal(await notice.count(), 1)
    const card = await notice.boundingBox()
    for (const action of [
      tour,
      button('Book a walkthrough'),
      link('Register your company'),
      open,
    ]) {
      const box = await action.boundingBox()
      assert.ok(
        box.x >= card.x + card.width ||
          box.x + box.width <= card.x ||
          box.y >= card.y + card.height ||
          box.y + box.height <= card.y,
        'the beta pop-up covers a button',
      )
    }
    // Each way to close it, and it stays closed on return in this session.
    for (const close of [
      // Phones show a one-line notice with only the × button.
      ...(width >= 768
        ? [() => notice.getByRole('button', { name: 'Got it' }).click()]
        : []),
      () => notice.getByRole('button', { name: 'Close' }).click(),
      () => page.keyboard.press('Escape'),
    ]) {
      await page.evaluate(() => sessionStorage.clear())
      await page.reload()
      await notice.waitFor()
      await close()
      await notice.waitFor({ state: 'detached' })
      await page.reload()
      await hero.waitFor()
      assert.equal(await notice.count(), 0)
    }
    await checkLanding()
    await link('Register your company').click()
    await heading('Company setup').waitFor()
    await button('I already have an account').waitFor()
    await button('Create an account').click()
    await page
      .getByRole('dialog', { name: 'Create your account' })
      .getByRole('button', { name: 'Close', exact: true })
      .click()
    await back.click()
    await visitDemo()
    await main.getByRole('heading', { name: 'Enterprise Demo' }).waitFor()
    await button('Create an account').waitFor()
    await back.click()
    // Signing in from the landing page leads to the workspace page, which
    // explains itself if the sign-in window is closed.
    await open.click()
    const auth = page.getByRole('dialog', { name: 'Sign in to AgentLemon' })
    await auth.getByRole('button', { name: 'Close', exact: true }).click()
    await heading('Sign in to your workspace').waitFor()
    await link('Register your company').waitFor()
    await button('Create an account').waitFor()
    await button('Sign in').click()
    await auth.getByLabel('Email', { exact: true }).fill(email)
    await auth.getByLabel('Password', { exact: true }).fill(password)
    await auth.getByRole('checkbox', { name: /13 or older/ }).check()
    await auth.getByRole('button', { name: 'Sign in', exact: true }).click()

    await heading('Your workspace').waitFor()
    await button('Send verification email').waitFor()
    await back.click()
    await checkLanding()
    await register.click()
    await heading('Company setup').waitFor()
    await button('Send verification email').waitFor()
    await back.click()
    await open.click()
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes('accounts:sendOobCode') && response.ok(),
      ),
      button('Send verification email').click(),
    ])
    await visitDemo()
    await button('Send verification email').waitFor()
    await back.click()
    await accounts.updateUser(uid, { emailVerified: true })
    await open.click()
    await button('I have verified my email').click()
    await join.waitFor()
    await back.click()
    await checkLanding()
    // A new company has no workspace to join, and is told what to do instead.
    await open.click()
    await main.getByText(/not in a company workspace yet/).waitFor()
    await join.click()
    await main
      .getByText(/find a workspace for .*Register your company/)
      .waitFor()
    await link('Register your company').click()
    await main.getByLabel('Company name').fill('Practice company')
    await button('Get your code').click()
    const record = main.getByText(/^agentlemon-enterprise=/)
    await record.waitFor()
    await main.getByText('_agentlemon-enterprise', { exact: true }).waitFor()
    await main
      .getByText(`The full name is _agentlemon-enterprise.${domain}.`)
      .waitFor()
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    const token = await record.textContent()
    await back.click()
    await checkLanding()
    await open.click()
    await link('Continue company setup').click()
    assert.equal(await record.textContent(), token)
    // Coming back never replaces a code that may already be in DNS.
    assert.equal(await button('Get your code').count(), 0)
    // The page opens the workspace by itself once the job finds the code.
    const registration = db.collection('enterprise_registrations').doc(uid)
    assert.equal(
      await verifyRegistration(db, accounts, uid, async (host) =>
        host === '_agentlemon-enterprise.' + domain ? [[token]] : [],
      ),
      'opened',
    )
    await main.getByText(/You’re signed in as .* in the workspace/).waitFor()
    await link('Open your workspace').click()
    await heading('Practice company workspace').waitFor()
    await back.click()
    // Back to an outsider: registering a company that exists asks to join it.
    await membership.delete()
    await link('Register your company').click()
    await main.getByLabel('Company name').fill('Practice company')
    await button('Get your code').click()
    await pending.waitFor()
    assert.equal((await registration.get()).exists, false)
    await back.click()
    await checkLanding()
    await open.click()
    await pending.waitFor()
    assert.equal((await request.get()).data().email, email)
    // The workspace page can ask to join too, and shows the wait.
    await request.delete()
    await page.goto(preview + '/enterprise?workspace')
    await join.click()
    await pending.waitFor()
    assert.equal((await request.get()).data().email, email)

    let release
    const hold = new Promise((resolve) => {
      release = resolve
    })
    await page.route('**/accounts:lookup*', async (route) => {
      await hold
      await route.continue()
    })
    await page.reload({ waitUntil: 'domcontentloaded' })
    try {
      await main.getByText('Restoring session…').waitFor()
      assert.equal(await button('Sign in').count(), 0)
    } finally {
      release()
    }
    await pending.waitFor()
    assert.equal(await join.count(), 0)
    await back.click()
    await checkLanding()

    await db
      .batch()
      .set(membership, { email, role: 'member', active: true })
      .delete(request)
      .commit()
    await checkLanding()
    await open.click()
    // Members only have the library, so they never see the doors.
    await heading('Company library').waitFor()
    await button('Add an agent or skill').waitFor()
    assert.equal(await accessDoor.count(), 0)
    assert.equal(await home.count(), 0)
    await page.goBack()
    await open.waitFor()
    await page.goto(preview + '/enterprise?workspace=access')
    await heading('Company library').waitFor()
    assert.equal(await main.getByText('Requests to join').count(), 0)
    await back.click()

    await membership.update({ role: 'admin' })
    const colleague = 'kim@' + domain
    await org.collection('requests').doc('kim').set({ email: colleague })
    await open.click()
    await heading('Practice company workspace').waitFor()
    await main.getByText('1 waiting', { exact: true }).waitFor()
    await libraryDoor.click()
    await heading('Company library').waitFor()
    assert.ok(
      await heading('Company library').evaluate(
        (el) => el === document.activeElement,
      ),
    )
    await button('Add an agent or skill').click()
    await main.getByLabel('Name', { exact: true }).fill('Board Memo Editor')
    await main.getByLabel('Description').fill('Tidies board memos.')
    await main.getByLabel('Team', { exact: true }).fill('Writing')
    await main.getByLabel('Type').selectOption('skill')
    await main.getByLabel(/^Package/).setInputFiles({
      name: 'memo.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('practice file'),
    })
    await button('Upload privately').click()
    const download = button('Download Board Memo Editor')
    await download.waitFor()
    const [saved] = await Promise.all([
      page.waitForEvent('download'),
      download.click(),
    ])
    assert.equal(saved.suggestedFilename(), 'memo.zip')
    await button('Edit Board Memo Editor').click()
    await main.getByLabel('Name', { exact: true }).fill('Memo Editor')
    await button('Save changes').click()
    await button('Download Memo Editor').waitFor()
    // Cards sit under their team, and the team buttons show one at a time.
    for (const [name, category] of [
      ['Model Reviewer', 'Finance'],
      ['Contract Summarizer', 'finance '],
      ['Loose Notes', ''],
    ])
      await org.collection('items').add({
        name,
        category,
        kind: 'agent',
        description: 'Practice item.',
        filename: 'practice.zip',
        file: Buffer.from('practice file'),
        owner: uid,
        creator: email,
        createdAt: new Date(),
      })
    await button('Refresh library').click()
    await button('Download Loose Notes').waitFor()
    const teams = main.getByRole('heading', { level: 3 })
    assert.deepEqual(
      (await teams.allTextContents()).map((text) => text.trim()),
      ['Finance 2 items', 'Writing 1 item', 'No team 1 item'],
    )
    const finance = button('Finance')
    await finance.click()
    assert.equal(await finance.getAttribute('aria-pressed'), 'true')
    assert.equal(await teams.count(), 1)
    assert.equal(await button('Download Memo Editor').count(), 0)
    await button('All teams').click()
    const search = main.getByRole('searchbox')
    await search.fill('nothing like it')
    await main.getByText('Nothing matches your search.').waitFor()
    await search.fill('memo')
    await button('Download Memo Editor').waitFor()
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    await home.click()
    await accessDoor.click()
    await heading('Employee access').waitFor()
    await button('Approve ' + colleague).click()
    await main.getByText(/No one is waiting/).waitFor()
    const kim = main.getByRole('listitem').filter({ hasText: colleague })
    await kim.getByRole('button', { name: 'Make administrator' }).click()
    await kim.getByRole('button', { name: 'Make member' }).waitFor()
    await kim.getByRole('button', { name: 'Turn off access' }).click()
    await kim.getByText(/Access is off/).waitFor()
    assert.deepEqual(
      (await org.collection('members').doc('kim').get()).data(),
      { email: colleague, active: false, role: 'admin' },
    )
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    await page.goBack()
    await heading('Practice company workspace').waitFor()
    await membership.update({ active: false })
    await main.getByText(/Company access is disabled/).waitFor()
    assert.equal(await libraryDoor.count(), 0)
    await back.click()
    await checkLanding()

    await visitDemo()
    await main
      .getByText(domain + ' · Enterprise Demo · Administrator')
      .waitFor()
    // Your own demo is already open, so no button offers to open it again.
    const code = main.getByLabel(/invitation code/)
    const openDemo = button('Open workspace')
    const myDemo = button('Back to my demo')
    const ownDemo = main.getByRole('heading', { name: 'Your demo workspace' })
    const coworkerDemo = main.getByRole('heading', {
      name: 'Your coworker’s workspace',
    })
    const shown = (heading) =>
      heading.evaluate((el) => {
        const { top, bottom } = el.getBoundingClientRect()
        return (
          el === document.activeElement && top >= 0 && bottom <= innerHeight
        )
      })
    await ownDemo.waitFor()
    assert.equal(await code.inputValue(), '')
    assert.equal(await myDemo.count(), 0)
    // An empty box or a pasted link is refused in place, never a crash.
    for (const wrong of ['', 'https://agentlemon.dev/enterprise']) {
      await code.fill(wrong)
      await openDemo.click()
      assert.equal(await code.evaluate((el) => el.validity.valid), false)
      await ownDemo.waitFor()
    }
    // A coworker's code opens their workspace, and the way back works.
    const boss = await accounts.createUser({
      email: 'boss@' + domain,
      password,
      emailVerified: true,
    })
    const coworker = db.collection('enterprise_demos').doc(boss.uid)
    await coworker.set({
      owner: boss.uid,
      email: 'boss@' + domain,
      domain,
      name: domain,
    })
    await coworker
      .collection('members')
      .doc(uid)
      .set({ email, role: 'member', active: true })
    await code.fill(` ${boss.uid} `)
    await openDemo.click()
    await coworkerDemo.waitFor()
    await main.getByText(domain + ' · Enterprise Demo · Member').waitFor()
    assert.ok(await shown(coworkerDemo))
    await myDemo.click()
    await ownDemo.waitFor()
    await main
      .getByText(domain + ' · Enterprise Demo · Administrator')
      .waitFor()
    assert.ok(await shown(ownDemo))
    assert.equal(await myDemo.count(), 0)

    await page.goto(preview + '/enterprise?demo=invite-123')
    assert.equal(await code.inputValue(), 'invite-123')
    await button('Request demo access').waitFor()
    await back.click()
    await hero.waitFor()
    assert.deepEqual(errors, [])
  })
}

test('A personal email is told to use a work email for the demo', async (t) => {
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 375, height: 900 } })
  page.setDefaultTimeout(12000)
  const email = `person-${Date.now()}@gmail.com`
  const password = 'a-practice-password'
  const { uid } = await accounts.createUser({
    email,
    password,
    emailVerified: true,
  })
  await page.addInitScript((id) => {
    localStorage.setItem(
      'agentlemon.profile.' + id,
      JSON.stringify({ welcomed: true }),
    )
  }, uid)
  await page.goto(preview + '/enterprise?demo')
  const welcome = page.getByRole('dialog', {
    name: 'Confused? Try AgentLemon Academy',
  })
  await welcome.waitFor()
  await page.keyboard.press('Escape')
  await welcome.waitFor({ state: 'detached' })
  const main = page.getByRole('main')
  await main.getByRole('button', { name: 'Employee sign in' }).click()
  const auth = page.getByRole('dialog', { name: 'Sign in to AgentLemon' })
  await auth.getByLabel('Email', { exact: true }).fill(email)
  await auth.getByLabel('Password', { exact: true }).fill(password)
  await auth.getByRole('checkbox', { name: /13 or older/ }).check()
  await auth.getByRole('button', { name: 'Sign in', exact: true }).click()
  await main.getByText(/Demo workspaces need a work email/).waitFor()
  // Neither button could do anything for this account.
  for (const name of ['Open workspace', 'Back to my demo'])
    assert.equal(await main.getByRole('button', { name }).count(), 0)
  // The landing page still offers registration, and says how to do it.
  await main.getByRole('link', { name: 'Back to Enterprise Beta' }).click()
  await main.getByRole('button', { name: 'Open your workspace' }).click()
  await main
    .getByText(/personal email. To open your company’s workspace, sign out/)
    .waitFor()
  await main.getByRole('link', { name: 'Back to Enterprise Beta' }).click()
  await main.getByRole('link', { name: 'Register your company' }).click()
  await main.getByText(/which is a personal email/).waitFor()
  await main.getByRole('button', { name: 'Sign out and continue' }).click()
  // Signing in with a work email from here leads straight to the code.
  const work = `boss@new-${Date.now()}.example`
  const boss = await accounts.createUser({
    email: work,
    password,
    emailVerified: true,
  })
  await page.evaluate((id) => {
    localStorage.setItem(
      'agentlemon.profile.' + id,
      JSON.stringify({ welcomed: true }),
    )
  }, boss.uid)
  await main.getByRole('button', { name: 'I already have an account' }).click()
  await auth.getByLabel('Email', { exact: true }).fill(work)
  await auth.getByLabel('Password', { exact: true }).fill(password)
  await auth.getByRole('checkbox', { name: /13 or older/ }).check()
  await auth.getByRole('button', { name: 'Sign in', exact: true }).click()
  await main.getByLabel('Company name').fill('New company')
  await main.getByRole('button', { name: 'Get your code' }).click()
  await main.getByText(/^agentlemon-enterprise=/).waitFor()
})

for (const width of [1440, 375]) {
  test(`Anyone can take the tour without an account at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      channel: process.env.CHROME_CHANNEL,
    })
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(12000)
    const problems = []
    page.on('pageerror', (error) => problems.push(error.message))
    page.on('download', () => problems.push('a file was downloaded'))
    page.on('request', (request) => {
      if (/firestore|:8080/i.test(request.url()))
        problems.push('the database was called: ' + request.url())
    })
    const main = page.getByRole('main')
    const button = (name) => main.getByRole('button', { name, exact: true })
    const link = (name) => main.getByRole('link', { name, exact: true })
    const title = (name) =>
      main.getByRole('heading', { level: 1, name, exact: true })
    async function arrived(name) {
      await title(name).waitFor()
      assert.ok(
        await title(name).evaluate((el) => el === document.activeElement),
      )
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      )
      assert.equal(await main.locator('input[type=file]').count(), 0)
    }

    await page.goto(preview + '/enterprise')
    const welcome = page.getByRole('dialog', {
      name: 'Confused? Try AgentLemon Academy',
    })
    await welcome.waitFor()
    await page.keyboard.press('Escape')
    await welcome.waitFor({ state: 'detached' })
    await link('Take a quick tour').click()
    await arrived('Sample company workspace')
    await main.getByText('2 waiting', { exact: true }).waitFor()
    await main.getByRole('link', { name: /^Company library/ }).click()
    await arrived('Company library')

    // Files stay out of reach: every button that would move one is off.
    assert.ok(await button('Add an agent or skill').isDisabled())
    const downloads = main.getByRole('button', { name: /^Download / })
    assert.equal(await downloads.count(), 5)
    for (const download of await downloads.all())
      assert.ok(await download.isDisabled())
    await button('Finance').click()
    assert.equal(await downloads.count(), 2)
    await main.getByRole('searchbox').fill('nothing like it')
    await main.getByText('Nothing matches your search.').waitFor()

    await link('Next').click()
    await arrived('Employee access')
    await button('Approve jordan@example.com').click()
    await button('Turn off access for jordan@example.com').click()
    await main.getByText('Member · Access is off').waitFor()
    await button('Decline casey@example.com').click()
    await main.getByText(/No one is waiting/).waitFor()
    // The home screen follows along, and a reload starts over.
    await page.goBack()
    await page.goBack()
    await arrived('Sample company workspace')
    await main.getByText('3 people can use this workspace.').waitFor()
    await page.reload()
    await main.getByText('2 waiting', { exact: true }).waitFor()

    await page.goto(preview + '/enterprise?tour=finish')
    await link('Register your company').waitFor()
    const book = button('Book a walkthrough')
    await book.click()
    await page
      .getByRole('dialog', { name: 'Request a Demo' })
      .getByRole('button', { name: 'Close demo request' })
      .click()
    assert.ok(await book.evaluate((el) => el === document.activeElement))
    assert.deepEqual(problems, [])
    assert.equal(await link('Try a demo workspace').count(), 0)
    await page.goto(preview + '/enterprise?tour=unknown')
    await link('Leave the tour').click()
    await link('Take a quick tour').waitFor()
  })
}
