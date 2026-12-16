import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkDetails,
  EMPTY_DETAILS,
  linkLabel,
  parseDetails,
  safeLink,
} from '../src/lib/profileDetails'
import { bannerPreset, isAvatarChoice } from '../src/lib/profilePresets'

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
