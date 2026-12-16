import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  SETTINGS_SECTIONS,
  sectionFromLocation,
  sectionPath,
} from '../src/components/settings/sections.ts'

test('Settings opens on General and reads ?section=', () => {
  assert.equal(sectionFromLocation('', ''), 'general')
  assert.equal(sectionFromLocation('?section=appearance', ''), 'appearance')
  assert.equal(sectionFromLocation('?section=nope', ''), 'general')
})

test('old #settings-... anchors land on the right section', () => {
  assert.equal(sectionFromLocation('', '#settings-connector'), 'connections')
  assert.equal(sectionFromLocation('', '#settings-preferences'), 'general')
  assert.equal(sectionFromLocation('', '#settings-appearance'), 'appearance')
  assert.equal(sectionFromLocation('', '#unknown'), 'general')
})

test('every section has a path that reads back to itself', () => {
  for (const { id } of SETTINGS_SECTIONS) {
    const [path, query = ''] = sectionPath(id).split('?')
    assert.equal(path, '/settings')
    assert.equal(sectionFromLocation(query ? `?${query}` : '', ''), id)
  }
})
