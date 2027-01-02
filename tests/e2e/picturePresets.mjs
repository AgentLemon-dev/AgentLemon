import assert from 'node:assert/strict'
import {
  actors,
  origin,
  pictureFixture,
  profilePath,
} from './pictureFixture.mjs'

const googlePhoto = 'https://example.invalid/test-google-avatar.svg'
const skill = {
  skill_schema_version: 1,
  visibility: 'public',
  id: 'field-notes',
  version: '1.0.0',
  name: 'field-notes',
  title: 'Field notes',
  description: 'Organize notes from a fictional research project.',
  author: {
    uid: 'sample',
    name: 'Élodie Sample',
    handle: 'sample',
    verified: false,
  },
  tags: ['research'],
  stats: { updated_at: '2026-12-30T12:00:00.000Z' },
  files: [{ path: 'SKILL.md', kind: 'instructions', bytes: 27 }],
}
const comments = [
  {
    id: 'sample-comment',
    author_uid: actors.owner,
    author_handle: 'sample',
    body: 'The checklist helped me organize a week of field notes.',
    created_at: '2027-01-01T12:00:00.000Z',
  },
  {
    id: 'visitor-comment',
    author_handle: 'river-notes',
    body: 'I saved the example for my next research project.',
    created_at: '2027-01-01T14:00:00.000Z',
  },
]

function decodeArtwork(root) {
  return root
    .locator('[data-picture-preset]:visible')
    .evaluateAll(async (elements) => {
      const designs = new Set()
      for (const element of elements) {
        const background = getComputedStyle(element).backgroundImage
        if (background !== 'none') designs.add(background.slice(5, -2))
      }
      await Promise.all(
        [...designs].map(async (url) => {
          const image = new Image()
          image.src = url
          await image.decode()
        }),
      )
      return designs.size
    })
}

export async function checkPicturePresets(
  browser,
  width,
  theme,
  screenshotDir,
) {
  const fixture = pictureFixture({
    initialDetails: { banner: 'dusk', avatar: 'wave' },
    displayName: 'Élodie Sample',
    googleUrl: googlePhoto,
  })
  const owner = await browser.newPage({ viewport: { width, height: 900 } })
  const member = await browser.newPage({ viewport: { width, height: 900 } })
  const saveButton = (dialog) =>
    dialog.getByRole('button', { name: 'Save profile', exact: true })
  const edit = async () => {
    await owner
      .getByRole('button', { name: 'Edit profile', exact: true })
      .click()
    return owner.getByRole('dialog', { name: 'Edit profile' })
  }
  const preset = (root, id) =>
    root.locator(`[data-picture-preset="${id}"]:visible`)
  const checkInitial = async (root, id, letter) => {
    await preset(root, id)
      .filter({ hasText: new RegExp(`^${letter}$`) })
      .waitFor()
  }
  const snap = async (page, stage) => {
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    )
    if (browser.browserType().name() !== 'chromium') return
    await decodeArtwork(page)
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({
      path: `${screenshotDir}/presets-${width}-${theme}-${stage}.png`,
      animations: 'disabled',
    })
  }

  try {
    await fixture.prepare(owner, actors.owner, theme)
    await fixture.prepare(member, actors.member, theme)
    await member.addInitScript(() => {
      localStorage.setItem(
        'agentlemon.profile.visitor',
        JSON.stringify({ handle: 'sample-visitor', welcomed: true }),
      )
    })
    await owner.route(googlePhoto, (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#6d3971"/></svg>',
      }),
    )
    await member.route('**/skills.json', (route) =>
      route.fulfill({ json: { skill_schema_version: 1, skills: [skill] } }),
    )
    await member.route('**/skills/field-notes/1.0.0.json', (route) =>
      route.fulfill({
        json: {
          ...skill,
          files: [
            {
              path: 'SKILL.md',
              kind: 'instructions',
              content: `---\nname: field-notes\ndescription: ${skill.description}\n---\n\n# Field notes\n\nKeep a log.`,
            },
          ],
        },
      }),
    )
    await member.route(
      /\/src\/components\/ratings\/useLiveRatings\.ts(?:\?.*)?$/,
      (route) =>
        route.fulfill({
          contentType: 'text/javascript',
          body: `export function useLiveRatings() {
          return { thumbs_up: 2, thumbs_down: 0, moreComments: false, comments: ${JSON.stringify(comments)} };
        }`,
        }),
    )
    await owner.goto(origin + '/me')
    const hero = owner.locator('main .pf-hand')
    await preset(hero, 'midnight-ridge').waitFor()
    await checkInitial(hero, 'blue-ripple', 'É')

    let dialog = await edit()
    const bannerChoices = dialog.getByRole('group', {
      name: 'Banner',
      exact: true,
    })
    const photoChoices = dialog.getByRole('group', {
      name: 'Photo',
      exact: true,
    })
    await bannerChoices
      .getByRole('button', { name: 'Midnight ridge', pressed: true })
      .waitFor()
    await photoChoices
      .getByRole('button', { name: 'Blue ripple', pressed: true })
      .waitFor()

    assert.equal(await decodeArtwork(dialog), 24)
    const city = theme === 'light' ? 'Manhattan at dusk' : 'Chicago blue hour'
    const cityId = theme === 'light' ? 'manhattan-at-dusk' : 'chicago-blue-hour'
    await bannerChoices.getByRole('button', { name: city, exact: true }).click()
    await photoChoices
      .getByRole('button', { name: 'Ink orbit', exact: true })
      .click()
    if (width === 375) await owner.setViewportSize({ width, height: 1050 })
    await snap(owner, 'editor')
    await saveButton(dialog).click()
    await dialog.waitFor({ state: 'detached' })

    await member.goto(origin + profilePath)
    const visitorHero = member.locator('main .pf-hand')
    const banner = preset(visitorHero, cityId)
    await banner.waitFor()
    const box = await banner.boundingBox()
    assert.equal(Math.round(box.height), width === 375 ? 112 : 282)
    await checkInitial(visitorHero, 'ink-orbit', 'É')
    await snap(member, 'profile')

    await member.goto(origin + '/skills/field-notes')
    await member
      .getByRole('heading', { name: 'Field notes', exact: true })
      .waitFor()
    const list = member.getByRole('list', { name: 'Comments' })
    await list.getByText(comments[0].body, { exact: true }).waitFor()
    await checkInitial(list, 'ink-orbit', 'É')
    const circle = preset(list, 'ink-orbit')
    assert.equal(Math.round((await circle.boundingBox()).width), 32)
    await list.getByText('R', { exact: true }).waitFor()
    await list.scrollIntoViewIfNeeded()
    await snap(member, 'comments')

    if (width === 1440 && theme === 'light') {
      const nav = owner.locator('header a[href="/me"]')
      await checkInitial(nav, 'ink-orbit', 'É')
      dialog = await edit()
      await dialog.getByRole('button', { name: 'Your Google photo' }).click()
      await saveButton(dialog).click()
      await dialog.waitFor({ state: 'detached' })
      await nav.locator('[data-picture-state="google"]').waitFor()
    }
  } finally {
    await owner.close()
    await member.close()
  }
}
