import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Timestamp } from 'firebase-admin/firestore'
import { header } from '../src/lib/pictureFormat'
import {
  erasePictures,
  review,
  runQueue,
  verdict,
} from '../scripts/pictureReview'

const clear = { adult: 'UNLIKELY', violence: 'POSSIBLE', racy: 'LIKELY' }
test('SafeSearch thresholds and incomplete results', () => {
  assert.equal(verdict(clear), 'approved')
  for (const key of ['adult', 'violence', 'racy']) {
    assert.equal(verdict({ ...clear, [key]: 'VERY_LIKELY' }), 'rejected')
    assert.equal(verdict({ ...clear, [key]: 'UNKNOWN' }), 'wait')
    assert.equal(
      verdict({ ...clear, [key]: 'LIKELY' }),
      key === 'racy' ? 'approved' : 'rejected',
    )
  }
  assert.equal(verdict({}), 'wait')
})

const jpeg = Buffer.from(
  'ffd8ffc00011080200020003012200021101031101ffda0008010100003f0012ff00ffd9',
  'hex',
)
test('the job refuses comments, location segments and wrong dimensions', () => {
  assert.doesNotThrow(() => header(jpeg, 'photo'))
  assert.throws(() => header(jpeg, 'banner'))
  for (const marker of [0xe1, 0xed, 0xfe]) {
    const tagged = Buffer.concat([
      jpeg.subarray(0, 2),
      Buffer.from([255, marker, 0, 5, 71, 80, 83]),
      jpeg.subarray(2),
    ])
    assert.throws(() => header(tagged, 'photo'))
    assert.deepEqual(Buffer.concat(header(tagged, 'photo', true)), jpeg)
  }
})

test('nothing may follow the picture: the server refuses it, the site cuts it', () => {
  const extra = Buffer.from('GPS 40.1,-79.9')
  for (const tail of [
    extra,
    Buffer.concat([extra, Buffer.from([255, 217])]),
    jpeg,
  ]) {
    const padded = Buffer.concat([jpeg, tail])
    assert.throws(() => header(padded, 'photo'))
    assert.deepEqual(Buffer.concat(header(padded, 'photo', true)), jpeg)
  }
  // Cut off, or a metadata segment between the scan and the end.
  assert.throws(() => header(jpeg.subarray(0, -2), 'photo'))
  const hidden = Buffer.concat([
    jpeg.subarray(0, -2),
    Buffer.from([255, 225, 0, 5, 71, 80, 83, 255, 217]),
  ])
  assert.throws(() => header(hidden, 'photo'))
  assert.throws(() => header(hidden, 'photo', true))
})

test('account deletion carries on when the storage bucket does not exist yet', async () => {
  const f = fixture()
  const failing = (code: number) =>
    ({
      ...f.bucket,
      file: () => ({ delete: async () => [] }),
      getFiles: async () => {
        throw Object.assign(Error('bucket'), { code })
      },
    }) as unknown as typeof f.bucket
  await erasePictures(f.db, failing(404), 'member')
  assert.ok(!f.rows.has(f.ticket))
  assert.ok(!f.rows.has(f.current))
  await assert.rejects(erasePictures(fixture().db, failing(403), 'member'))
})

// In-memory fakes exercise the job itself, including the transaction gates,
// without credentials, a real image, or a network request.
function fixture() {
  const rows = new Map<string, Record<string, unknown>>()
  const objects = new Map<string, Buffer>()
  const waiting = 'waiting/member/new',
    current = 'picture_images/member_photo',
    ticket = 'picture_jobs/member'
  const old = 'approved/member/photo/previous'
  objects.set(waiting, jpeg)
  objects.set(old, Buffer.from('old'))
  rows.set('config/pictures', { enabled: true })
  rows.set('users/member', {})
  rows.set(current, {
    uid: 'member',
    kind: 'photo',
    hash: 'old',
    id: 'previous',
    removed: false,
  })
  rows.set(ticket, {
    id: 'new',
    state: 'pending',
    kind: 'photo',
    count: 1,
    at: Timestamp.now(),
  })
  function doc(path: string) {
    return {
      path,
      get: async () => snap(path),
      delete: async () => rows.delete(path),
      set: async (data: object) => rows.set(path, { ...data }),
      update: async (data: object) =>
        rows.set(path, { ...rows.get(path), ...data }),
    }
  }
  function snap(path: string) {
    const data = rows.get(path)
    return {
      get: (key: string) => data?.[key],
      id: path.split('/')[1],
      exists: !!data,
      data: () => data,
      ref: doc(path),
    }
  }
  const db = {
    doc,
    collection: (name: string) => {
      const list = () =>
        [...rows.keys()].filter((p) => p.startsWith(name + '/')).map(snap)
      return {
        doc: (id: string) => doc(name + '/' + id),
        get: async () => ({ docs: list() }),
        where: (key: string, op: string, value: unknown) => ({
          get: async () => ({
            docs: list().filter((s) =>
              op === 'in'
                ? (value as unknown[]).includes(s.get(key))
                : op === '==' && s.get(key) === value,
            ),
          }),
        }),
      }
    },
    runTransaction: async (fn: (t: object) => unknown) =>
      fn({
        get: (ref: ReturnType<typeof doc>) => ref.get(),
        getAll: (...refs: ReturnType<typeof doc>[]) =>
          Promise.all(refs.map((r) => r.get())),
        set: (ref: ReturnType<typeof doc>, data: object) => ref.set(data),
        update: (ref: ReturnType<typeof doc>, data: object) => ref.update(data),
        delete: (ref: ReturnType<typeof doc>) => ref.delete(),
      }),
  } as unknown as Parameters<typeof review>[0]
  function file(name: string) {
    const bytes = objects.get(name)
    const metadata = {
      md5Hash: bytes && createHash('md5').update(bytes).digest('base64'),
      size: bytes?.length,
      contentType: 'image/jpeg',
      timeCreated: new Date(0).toISOString(),
      generation: '1',
    }
    return {
      name,
      metadata,
      exists: async () => [objects.has(name)],
      delete: async () => objects.delete(name),
      getMetadata: async () => [file(name).metadata],
      copy: async (to: { name: string }) =>
        objects.set(to.name, Buffer.from(objects.get(name)!)),
      download: async () => [objects.get(name)],
    }
  }
  const bucket = {
    name: 'sample',
    file,
    getFiles: async ({ prefix }: { prefix: string }) => [
      [...objects.keys()].filter((p) => p.startsWith(prefix)).map(file),
    ],
  } as unknown as Parameters<typeof review>[1]
  const run = (check: Parameters<typeof review>[3]) =>
    review(
      db,
      bucket,
      snap(ticket) as unknown as Parameters<typeof review>[2],
      check,
    )
  return { db, bucket, run, rows, objects, current, old, waiting, ticket }
}
test('wait, timeout, spending pause and daily ceiling keep the old picture', async () => {
  const f = fixture()
  await f.run(async () => verdict({}))
  await assert.rejects(
    f.run(async () => {
      throw Error('timeout')
    }),
  )
  f.rows.set('config/spending', { paused: true })
  await f.run(async () => assert.fail())
  f.rows.delete('config/spending')
  f.rows.set('config/picture_usage', {
    day: new Date().toISOString().slice(0, 10),
    count: 100,
  })
  await f.run(async () => assert.fail())
  assert.equal(f.rows.get(f.current)?.id, 'previous')
  assert.equal(f.objects.size, 2)
  assert.equal(f.rows.get(f.ticket)?.state, 'pending')
})
test('rejection deletes both new copies, replacement publishes only the checked generation', async () => {
  const f = fixture()
  await f.run(async () => 'rejected')
  assert.deepEqual([...f.objects.keys()], [f.old])
  const g = fixture()
  await g.run(async (uri) => {
    assert.match(uri, /^gs:\/\/sample\/approved\//)
    g.objects.set(g.waiting, Buffer.from('swapped'))
    return 'approved'
  })
  assert.deepEqual([...g.objects.values()], [jpeg])
  assert.ok(g.objects.has('approved/member/photo/' + g.rows.get(g.current)?.id))
})
test('remove, wipe, erasure and orphan sweep preserve locked evidence', async () => {
  for (const action of ['remove', 'wipe', 'erase', 'lock']) {
    const f = fixture()
    f.objects.set('locked/existing', Buffer.from('preserved'))
    f.objects.set('approved/member/photo/orphan', Buffer.from('unused'))
    f.rows.set(f.ticket, { ...f.rows.get(f.ticket), state: 'cancel' })
    if (action === 'remove')
      f.rows.set(f.current, { ...f.rows.get(f.current), removed: true })
    if (action === 'wipe') f.rows.set('picture_wipes/member', {})
    if (action === 'lock') {
      const hash = createHash('md5').update('old').digest('hex')
      f.rows.set(f.current, { ...f.rows.get(f.current), hash })
      f.rows.set('picture_bans/' + hash, { pending: true, locked: true })
    }
    if (action === 'erase') await erasePictures(f.db, f.bucket, 'member')
    else await runQueue(f.db, f.bucket, async () => assert.fail())
    assert.equal(f.objects.size, action === 'lock' ? 2 : 1)
    assert.ok([...f.objects.keys()].every((key) => key.startsWith('locked/')))
    assert.ok(!f.rows.has(f.current))
  }
})
