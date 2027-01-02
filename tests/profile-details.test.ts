import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkDetails,
  EMPTY_DETAILS,
  linkLabel,
  parseDetails,
  safeLink,
} from '../src/lib/profileDetails'
import {
  AVATAR_PRESETS,
  BANNER_PRESETS,
  avatarPreset,
  bannerPreset,
  isAvatarChoice,
  profileInitial,
} from '../src/lib/profilePresets'

test('links must be https and are shown without the scheme', () => {
  assert.equal(safeLink('http://example.com'), null)
  assert.equal(safeLink('javascript:alert(1)'), null)
  assert.equal(safeLink('https://user:pw@example.com'), null)
  assert.equal(safeLink('localhost'), null)
  const url = safeLink('www.example.com/me/')
  assert.ok(url)
  assert.equal(linkLabel(url), 'example.com/me')
})

test('checkDetails trims, drops blanks and rejects bad input', () => {
  const ok = checkDetails({
    ...EMPTY_DETAILS,
    bio: '  hi  ',
    links: ['example.com', '  '],
  })
  assert.equal(ok.bio, 'hi')
  assert.deepEqual(ok.links, ['https://example.com/'])
  assert.throws(() => checkDetails({ ...EMPTY_DETAILS, bio: 'x'.repeat(241) }))
  assert.throws(() =>
    checkDetails({ ...EMPTY_DETAILS, links: ['http://a.com'] }),
  )
  assert.throws(() => checkDetails({ ...EMPTY_DETAILS, banner: 'nope' }))
  assert.throws(() => checkDetails({ ...EMPTY_DETAILS, avatar: 'nope' }))
})

test('stored data that is odd reads as defaults', () => {
  assert.deepEqual(parseDetails(undefined), EMPTY_DETAILS)
  const d = parseDetails({
    bio: 5,
    links: ['http://a.com', 'https://b.com'],
    banner: 'gone',
    avatar: 'bolt',
  })
  assert.equal(d.bio, '')
  assert.deepEqual(d.links, ['https://b.com'])
  assert.equal(d.banner, 'theme')
  assert.equal(d.avatar, 'bolt')
  assert.equal(bannerPreset('gone').id, 'theme')
  assert.equal(bannerPreset('violet').id, 'theme')
  assert.ok(isAvatarChoice('google'))
})

test('all twelve designs in each picker save and read back within the rules size limit', () => {
  assert.equal(new Set(BANNER_PRESETS.map(({ id }) => id)).size, 12)
  assert.equal(new Set(AVATAR_PRESETS.map(({ id }) => id)).size, 12)
  for (const { id: banner } of BANNER_PRESETS) {
    for (const { id: avatar } of AVATAR_PRESETS) {
      assert.ok(banner.length <= 24 && avatar.length <= 24)
      const details = checkDetails({ ...EMPTY_DETAILS, banner, avatar })
      assert.deepEqual(parseDetails({ ...details }), details)
      assert.equal(bannerPreset(banner).id, banner)
      assert.equal(avatarPreset(avatar)?.id, avatar)
    }
  }
})

test('every retired preset resolves while theme and Google remain the defaults', () => {
  const banners = {
    theme: 'theme',
    violet: 'theme',
    lemon: 'alpine-dawn',
    dusk: 'midnight-ridge',
    citrus: 'paper-dunes',
    helix: 'orchid-current',
    stripes: 'liquid-gold',
    grid: 'sunday-grid',
    ripple: 'lemon-signal',
  }
  const avatars = {
    lemon: 'lemon-arc',
    bolt: 'citrine-ring',
    leaf: 'harbor',
    moon: 'ink-orbit',
    star: 'plum-dusk',
    wave: 'blue-ripple',
    diamond: 'golden-hour',
    spark: 'lemon-tile',
  }
  for (const [banner, expected] of Object.entries(banners)) {
    assert.equal(bannerPreset(banner).id, expected)
    assert.equal(parseDetails({ banner }).banner, banner)
  }
  for (const [avatar, expected] of Object.entries(avatars)) {
    assert.equal(avatarPreset(avatar)?.id, expected)
    assert.equal(parseDetails({ avatar }).avatar, avatar)
  }
  assert.equal(avatarPreset('google'), null)
  assert.deepEqual(
    parseDetails({ banner: 'toString', avatar: 'constructor' }),
    EMPTY_DETAILS,
  )
})

test('initials keep letters and marks in any script and skip emoji or digits', () => {
  const names = [
    ['  anna', 'A'],
    ['✨ 42 ', '?'],
    ['', '?'],
    ['🐈 Élise', 'É'],
    ['e\u0301loi', 'É'],
    ['ωμέγα', 'Ω'],
    ['жана', 'Ж'],
    ['مريم', 'م'],
    ['अनु', 'अ'],
    ['ส้ม', 'ส้'],
    ['李雷', '李'],
    ['ß', 'ß'],
    ['𐐷', '𐐏'],
  ]
  for (const [name, expected] of names)
    assert.equal(profileInitial(name), expected)
})
