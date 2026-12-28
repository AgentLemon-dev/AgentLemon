import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  decide,
  fetchSlots,
  inBackupWindow,
  issueBody,
  parseSeries,
  type Slot,
} from '../scripts/abuseWatch'

const SLOT = 600_000
// Tuesday 2026-12-29 12:07 UTC. The latest complete slot starts 12:30 minus
// 15 minutes, rounded down, minus one slot.
const NOW = Date.UTC(2026, 11, 29, 12, 7)
const lastStart = Math.floor((NOW - 15 * 60_000) / SLOT) * SLOT - SLOT

function week(perSlot: number, spike?: { slots: number; perSlot: number }) {
  const out: Slot[] = []
  for (let i = 0; i < 7 * 144 + 6; i += 1)
    out.push({ start: lastStart - i * SLOT, reads: perSlot })
  if (spike)
    for (let i = 0; i < spike.slots; i += 1)
      out[i] = { start: out[i]!.start, reads: spike.perSlot }
  return out
}

test('a normal week raises no alert', () => {
  const v = decide(week(300), NOW)
  assert.equal(v.alert, false)
  assert.equal(v.lastHour, 1800)
})

test('busy-but-normal never alerts below the floor', () => {
  // 10x the usual, but only 18,000 reads an hour: under the 50,000 floor.
  const v = decide(week(300, { slots: 6, perSlot: 3000 }), NOW)
  assert.equal(v.alert, false)
})

test('a real spike alerts: far above the floor and far above normal', () => {
  const v = decide(week(300, { slots: 6, perSlot: 30_000 }), NOW)
  assert.equal(v.alert, true)
  assert.equal(v.lastHour, 180_000)
})

test('a spike above the floor but near what this site always does is normal', () => {
  // The site always has busy hours of 60,000, so 70,000 is not 5x that.
  const data = week(10_000)
  data[0] = { start: data[0]!.start, reads: 11_000 }
  const v = decide(data, NOW)
  assert.equal(v.alert, false)
  assert.ok(v.threshold >= 300_000)
})

test('one slow, steady rise is not a spike', () => {
  assert.equal(decide(week(8000), NOW).alert, false)
})

test('the weekly backup window is skipped', () => {
  const monday = Date.UTC(2026, 11, 28, 7, 20)
  assert.equal(inBackupWindow(monday), true)
  assert.equal(inBackupWindow(Date.UTC(2026, 11, 28, 11, 0)), false)
  assert.equal(inBackupWindow(Date.UTC(2026, 11, 29, 7, 0)), false)
  const start = Math.floor((monday - 15 * 60_000) / SLOT) * SLOT - SLOT
  const data: Slot[] = []
  for (let i = 0; i < 7 * 144 + 6; i += 1)
    data.push({ start: start - i * SLOT, reads: i < 6 ? 500_000 : 300 })
  const v = decide(data, monday)
  assert.equal(v.alert, false)
  assert.match(v.reason, /backup/)
})

test('a steady 40,000 an hour stays under the hour floor but trips the day', () => {
  // 6,667 a slot is 40,000 an hour and 960,000 a day, on top of a quiet week.
  const data = week(300)
  for (let i = 0; i < 144; i += 1)
    data[i] = { start: data[i]!.start, reads: 6667 }
  const v = decide(data, NOW)
  assert.equal(v.lastHour <= 50_000, true)
  assert.equal(v.alert, true)
  assert.match(v.reason, /24 hours/)
})

test('a normal busy day does not trip the day limit', () => {
  // 30,000 reads a day is roughly 100 people. Far under 300,000.
  assert.equal(decide(week(21), NOW).alert, false)
  assert.equal(decide(week(21), NOW).lastDay < 300_000, true)
})

test('the backup does not count toward the day', () => {
  const monday = Date.UTC(2026, 11, 28, 12, 7)
  const start = Math.floor((monday - 15 * 60_000) / SLOT) * SLOT - SLOT
  const data: Slot[] = []
  for (let i = 0; i < 7 * 144 + 6; i += 1) {
    const at = start - i * SLOT
    data.push({ start: at, reads: inBackupWindow(at) ? 900_000 : 300 })
  }
  const v = decide(data, monday)
  assert.equal(v.alert, false)
})

test('missing data counts as quiet and does not throw', () => {
  const v = decide([], NOW)
  assert.equal(v.alert, false)
  assert.equal(v.lastHour, 0)
})

test('parseSeries adds series together and ignores junk', () => {
  const body = {
    timeSeries: [
      {
        points: [
          {
            interval: { endTime: '2026-12-29T12:10:00Z' },
            value: { int64Value: '5' },
          },
        ],
      },
      {
        points: [
          {
            interval: { endTime: '2026-12-29T12:10:00Z' },
            value: { int64Value: '7' },
          },
          { interval: { endTime: 'nonsense' }, value: { int64Value: '9' } },
        ],
      },
    ],
  }
  assert.deepEqual(parseSeries(body), [
    { start: Date.UTC(2026, 11, 29, 12, 0), reads: 12 },
  ])
  assert.deepEqual(parseSeries({}), [])
})

test('the alert text names no account and says nothing was frozen', () => {
  const text = issueBody(
    {
      alert: true,
      lastHour: 180000,
      normal: 1800,
      threshold: 50000,
      lastDay: 400000,
      dayNormal: 40000,
      dayThreshold: 300000,
      reason: '',
    },
    new Date(NOW),
  )
  assert.match(text, /Nothing has been frozen/)
  assert.match(text, /180,000/)
})

// A stand-in that anchors 10-minute buckets to the requested end time, as the
// Monitoring API documents its alignment.
function monitoring(perSlot: number, seen: URL[] = []): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input))
    seen.push(url)
    const end = Date.parse(url.searchParams.get('interval.endTime')!)
    const points = Array.from({ length: 7 * 144 }, (_, i) => ({
      interval: { endTime: new Date(end - i * SLOT).toISOString() },
      value: { int64Value: String(i < 9 ? perSlot : 300) },
    }))
    return Response.json({ timeSeries: [{ points }] })
  }) as typeof fetch
}

test('a fast reader is seen whatever minute the check runs', async () => {
  for (let minute = 0; minute < 10; minute += 1) {
    const at = Date.UTC(2026, 11, 29, 12, 40 + minute, 13)
    const seen: URL[] = []
    const slots = await fetchSlots('p', 't', at, monitoring(200_000, seen))
    assert.equal(
      Date.parse(seen[0]!.searchParams.get('interval.endTime')!) % SLOT,
      0,
    )
    assert.equal(decide(slots, at).alert, true, `minute ${minute}`)
  }
})

test('an empty answer is an error, not a quiet day', async () => {
  const empty = (async () => Response.json({})) as unknown as typeof fetch
  await assert.rejects(fetchSlots('p', 't', NOW, empty), /no read counts/)
})

test('buckets a few seconds off the clock are still counted', () => {
  const body = {
    timeSeries: [
      {
        points: [
          {
            interval: { endTime: '2026-12-29T12:09:47Z' },
            value: { int64Value: '4' },
          },
        ],
      },
    ],
  }
  assert.deepEqual(parseSeries(body), [
    { start: Date.UTC(2026, 11, 29, 12, 0), reads: 4 },
  ])
})
