import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  addPin,
  applyUpdate,
  applyUpdateKeep,
  emptyPins,
  findUpdates,
  pinKey,
  readStackPins,
  removePin,
  updatePrompt,
  type PinKey,
} from '../src/lib/stackPins'

const now = new Date('2026-12-12T00:00:00Z')
const item = {
  kind: 'skill' as const,
  id: 'options-pricing',
  version: '1.1.0',
  name: 'Options pricing',
  author: 'Maya Lin',
}
const pinned = () => addPin(emptyPins(now), item, 'claude', now)

test('a pin round-trips through the strict reader', () => {
  const doc = pinned()
  assert.deepEqual(readStackPins(JSON.parse(JSON.stringify(doc))), doc)
})

test('the reader refuses unknown keys and bad keys, and accepts a bookmark no AI uses', () => {
  const doc = pinned()
  assert.equal(readStackPins({ ...doc, extra: 1 }), null)
  assert.equal(
    readStackPins({
      ...doc,
      pins: { 'x:y': doc.pins['skill:options-pricing'] },
    }),
    null,
  )
  const bad = structuredClone(doc)
  bad.pins['skill:options-pricing'].stacks = Array(13).fill('s')
  assert.equal(readStackPins(bad), null)
  // Moved to "Not in an AI yet" (2026-12-17): kept in the list with no AI.
  const key = pinKey('skill', 'options-pricing')
  const kept = removePin(pinned(), key, 'claude', now, true)
  assert.deepEqual(kept.pins[key].stacks, [])
  assert.notEqual(readStackPins(JSON.parse(JSON.stringify(kept))), null)
  assert.equal(removePin(pinned(), key, 'claude', now).pins[key], undefined)
})

test('a newer public version is reported once, an equal or older one is not', () => {
  const doc = pinned()
  const key = pinKey('skill', 'options-pricing')
  const at = (v: string) => new Map<PinKey, string>([[key, v]])
  assert.equal(findUpdates(doc, at('1.1.0')).length, 0)
  assert.equal(findUpdates(doc, at('1.0.9')).length, 0)
  const [update] = findUpdates(doc, at('1.2.0'))
  assert.equal(update.from, '1.1.0')
  assert.equal(update.to, '1.2.0')
})

test('Keep hides that version, and a later release shows again', () => {
  const key = pinKey('skill', 'options-pricing')
  const [update] = findUpdates(pinned(), new Map([[key, '1.2.0']]))
  const kept = applyUpdateKeep(pinned(), update, now)
  assert.equal(findUpdates(kept, new Map([[key, '1.2.0']])).length, 0)
  assert.equal(findUpdates(kept, new Map([[key, '1.3.0']])).length, 1)
})

test('applying an update moves the pin and clears the dismissal', () => {
  const key = pinKey('skill', 'options-pricing')
  const kept = applyUpdateKeep(pinned(), { key, to: '1.2.0' }, now)
  const applied = applyUpdate(kept, key, '1.2.0', now)
  assert.equal(applied.pins[key].version, '1.2.0')
  assert.equal(applied.pins[key].dismissed_version, undefined)
})

test('an item that is no longer public is reported, and Keep silences it', () => {
  const [update] = findUpdates(pinned(), new Map())
  assert.equal(update.to, null)
  const kept = applyUpdateKeep(pinned(), update, now)
  assert.equal(findUpdates(kept, new Map()).length, 0)
})

test('removing the last stack deletes the pin; a second stack keeps it', () => {
  const key = pinKey('skill', 'options-pricing')
  const two = addPin(pinned(), item, 'chatgpt', now)
  assert.deepEqual(two.pins[key].stacks, ['claude', 'chatgpt'])
  assert.deepEqual(removePin(two, key, 'claude', now).pins[key].stacks, [
    'chatgpt',
  ])
  assert.equal(removePin(pinned(), key, 'claude', now).pins[key], undefined)
})

test('the prompt names both versions and forbids changes', () => {
  const key = pinKey('skill', 'options-pricing')
  const [update] = findUpdates(pinned(), new Map([[key, '1.2.0']]))
  const text = updatePrompt(update)
  assert.match(text, /1\.1\.0/)
  assert.match(text, /1\.2\.0/)
  assert.match(text, /Do not change anything/)
})

test('the site and the connector write the pinned brief the same way', async () => {
  const { pinnedBrief } = await import('../packages/connector/src/stacks')
  const { pinnedBriefText } = await import('../src/lib/stackPins')
  let doc = addPin(emptyPins(now), item, 'claude', now)
  doc = addPin(
    doc,
    {
      ...item,
      kind: 'agent',
      id: 'exam-coach',
      name: 'Exam coach',
      version: '2.1.0',
    },
    'claude',
    now,
  )
  const connector = pinnedBrief(
    (Object.entries(doc.pins) as [string, (typeof doc.pins)[PinKey]][]).map(
      ([key, pin]) => {
        const [kind, id] = key.split(':')
        return {
          kind: kind as 'agent' | 'skill',
          id,
          version: pin.version,
          name: pin.name,
          author: pin.author,
        }
      },
    ),
  )
  assert.equal(pinnedBriefText(doc, 'claude'), connector)
  assert.equal(pinnedBriefText(doc, 'chatgpt'), '')
})

test('updates are listed newest first', () => {
  const doc = pinned()
  doc.pins['skill:zeta'] = {
    ...doc.pins['skill:options-pricing'],
    name: 'Zeta',
  }
  const a = pinKey('skill', 'options-pricing')
  const versions = new Map<PinKey, string>([
    [a, '1.2.0'],
    ['skill:zeta', '1.2.0'],
  ])
  const updated = new Map<PinKey, string>([
    [a, '2026-12-01T00:00:00.000Z'],
    ['skill:zeta', '2026-12-10T00:00:00.000Z'],
  ])
  const list = findUpdates(doc, versions, updated)
  assert.deepEqual(
    list.map((u) => u.id),
    ['zeta', 'options-pricing'],
  )
})
