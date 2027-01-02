import { randomUUID } from 'node:crypto'
import type { Bucket, File } from '@google-cloud/storage'
import {
  FieldValue,
  Timestamp,
  type Firestore,
  type DocumentSnapshot,
} from 'firebase-admin/firestore'
import { formats, header, type Kind } from '../src/lib/pictureFormat'

const thresholds = { adult: 4, violence: 4, racy: 5 }
const likelihood = [
  'UNKNOWN',
  'VERY_UNLIKELY',
  'UNLIKELY',
  'POSSIBLE',
  'LIKELY',
  'VERY_LIKELY',
]
export function verdict(answer: Record<string, string> = {}) {
  const scores = Object.entries(thresholds).map(([key, limit]) => ({
    score: likelihood.indexOf(answer[key]),
    limit,
  }))
  if (
    ['medical', 'spoof'].some(
      (key) => key in answer && likelihood.indexOf(answer[key]) <= 0,
    )
  )
    return 'wait'
  if (scores.some(({ score }) => score <= 0)) return 'wait'
  return scores.some(({ score, limit }) => score >= limit)
    ? 'rejected'
    : 'approved'
}

export async function vision(uri: string, token: string) {
  const response = await fetch(
    'https://vision.googleapis.com/v1/images:annotate',
    {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            image: { source: { imageUri: uri } },
            features: [{ type: 'SAFE_SEARCH_DETECTION' }],
          },
        ],
      }),
    },
  )
  if (!response.ok) throw Error()
  const result = (await response.json()).responses?.[0]
  if (result?.error || !result?.safeSearchAnnotation) throw Error()
  return verdict(result.safeSearchAnnotation)
}

const imageKey = (uid: string, kind: Kind) => `picture_images/${uid}_${kind}`
const path = (uid: string, kind: Kind, id: string) =>
  `approved/${uid}/${kind}/${id}`
const remove = (file: File) => file.delete({ ignoreNotFound: true })
const hashOf = (md5: string) => Buffer.from(md5, 'base64').toString('hex')
async function copy(from: File, to: File) {
  await from.copy(to, {
    preconditionOpts: { ifGenerationMatch: 0 },
    contentType: 'image/jpeg',
    cacheControl: 'private, no-store',
    metadata: { sanitized: 'true' },
  })
  const [meta] = await to.getMetadata()
  if (
    meta.metadata?.firebaseStorageDownloadTokens ||
    meta.contentEncoding ||
    !meta.md5Hash
  )
    throw Error()
  return hashOf(meta.md5Hash)
}

// A locked original is copied before any destructive operation. No sweep
// lists this prefix. If the copy fails, keep the original for the retry.
async function dispose(
  db: Firestore,
  bucket: Bucket,
  file: File,
  hash: string,
) {
  if ((await db.doc('picture_bans/' + hash).get()).get('locked')) {
    const locked = bucket.file('locked/' + hash)
    if (!(await locked.exists())[0]) {
      if ((await copy(file, locked)) !== hash) throw Error()
    } else if (hashOf((await locked.getMetadata())[0].md5Hash!) !== hash)
      throw Error()
  }
  await remove(file)
}

async function retire(db: Firestore, bucket: Bucket, snap: DocumentSnapshot) {
  const { uid, kind, id, hash } = snap.data()!
  await dispose(db, bucket, bucket.file(path(uid, kind, id)), hash)
  await db.runTransaction(async (t) => {
    if ((await t.get(snap.ref)).get('id') === id) t.delete(snap.ref)
  })
}

export async function erasePictures(
  db: Firestore,
  bucket: Bucket,
  uid: string,
) {
  // Revoke both the ticket and the public pointers before enumerating files.
  await db.doc('picture_jobs/' + uid).delete()
  for (const kind of ['photo', 'banner'] as const) {
    const ref = db.doc(imageKey(uid, kind))
    const snap = await ref.get()
    if (snap.exists) {
      await ref.update({ removed: true })
      await retire(db, bucket, snap)
    }
  }
  for (const area of ['waiting', 'approved']) {
    // The switch can be on before the bucket is made. No bucket, no files.
    const [files] = await bucket
      .getFiles({ prefix: `${area}/${uid}/` })
      .catch((error: { code?: number }): [File[]] => {
        if (error.code === 404) return [[]]
        throw error
      })
    for (const file of files)
      await dispose(db, bucket, file, hashOf(file.metadata.md5Hash!))
  }
  for (const collection of ['picture_notices', 'picture_wipes'])
    await db.doc(collection + '/' + uid).delete()
}

async function reserve(db: Firestore) {
  const counter = db.doc('config/picture_usage')
  return db.runTransaction(async (t) => {
    const [usage, config, spending] = await t.getAll(
      counter,
      db.doc('config/pictures'),
      db.doc('config/spending'),
    )
    const day = new Date().toISOString().slice(0, 10)
    const count = usage.get('day') === day ? usage.get('count') : 0
    if (
      count >= 100 ||
      config.get('enabled') !== true ||
      (spending.exists && spending.get('paused') !== false)
    )
      return false
    t.set(counter, { day, count: count + 1 })
    return true
  })
}

type Check = (uri: string) => Promise<ReturnType<typeof verdict>>
export async function review(
  db: Firestore,
  bucket: Bucket,
  job: DocumentSnapshot,
  check: Check,
) {
  const uid = job.id
  const { id, kind, at, state } = job.data()! as {
    id: string
    kind: Kind
    at: Timestamp
    state: string
  }
  const waiting = bucket.file(`waiting/${uid}/${id}`)
  const current = db.doc(imageKey(uid, kind))
  const notice = db.doc('picture_notices/' + uid)
  const name = randomUUID()
  const candidate = bucket.file(path(uid, kind, name))
  const finish = async (result: string, hash = '') => {
    const published = await db.runTransaction(async (t) => {
      const latest = await t.get(job.ref)
      if (latest.get('id') !== id) return false
      let status = latest.get('state') === 'cancel' ? 'cancelled' : result
      if (status === 'approved') {
        const [ban, lock, account, config, spending, frozen, removal] =
          await t.getAll(
            db.doc('picture_bans/' + hash),
            db.doc('picture_locks/' + uid),
            db.doc('users/' + uid),
            db.doc('config/pictures'),
            db.doc('config/spending'),
            db.doc('frozen_accounts/' + uid),
            notice,
          )
        if (ban.exists || lock.exists || !account.exists || frozen.exists)
          status = 'rejected'
        else if (!config.get('enabled') || spending.get('paused')) return null
        else {
          t.set(current, { uid, kind, id: name, hash, removed: false })
          // The picture it was about has a replacement now.
          if (removal.get('kind') === kind) t.delete(notice)
        }
      }
      t.update(job.ref, { state: status, id: FieldValue.delete() })
      return status === 'approved'
    })
    if (published !== null) await remove(waiting)
    return published
  }
  if (state === 'cancel') {
    await finish('cancelled')
    return
  }
  if (!(await waiting.exists())[0]) {
    if (Date.now() - at.toMillis() > 600000) await finish('cancelled')
    return
  }
  const [meta] = await waiting.getMetadata()
  if (
    meta.contentType !== 'image/jpeg' ||
    meta.contentEncoding ||
    Number(meta.size) > formats[kind][2] ||
    !meta.md5Hash
  ) {
    await finish('rejected')
    return
  }
  const hash = hashOf(meta.md5Hash)
  if (
    (await db.doc('picture_bans/' + hash).get()).exists ||
    (await db.doc('picture_locks/' + uid).get()).exists
  ) {
    await finish('rejected')
    return
  }
  if (!(await reserve(db))) return 'paused'
  await job.ref.update(
    { attempt: Timestamp.now() },
    { lastUpdateTime: job.updateTime! },
  )
  const old = await current.get()
  // Staging under a new random name is unreadable until the transaction.
  // An ambiguous transaction result must never delete a published image.
  try {
    const source = bucket.file(waiting.name, { generation: meta.generation })
    if ((await copy(source, candidate)) !== hash) throw Error()
    // The whole file (500 KB at most), so nothing can ride along after the image.
    const [bytes] = await candidate.download({
      validation: false,
      decompress: false,
    })
    try {
      header(bytes, kind)
    } catch {
      await finish('rejected')
      return
    }
    const result = await check(`gs://${bucket.name}/${candidate.name}`)
    if (result === 'wait') return
    if ((await finish(result, hash)) && old.exists)
      await dispose(
        db,
        bucket,
        bucket.file(path(uid, kind, old.get('id'))),
        old.get('hash'),
      )
  } finally {
    if ((await current.get()).get('id') !== name) await remove(candidate)
  }
}

export async function runQueue(db: Firestore, bucket: Bucket, check: Check) {
  let failed = false
  async function step(action: () => Promise<void>) {
    try {
      await action()
    } catch {
      failed = true
      console.error('picture_step_failed')
    }
  }
  const images = db.collection('picture_images')
  for (const ban of (
    await db.collection('picture_bans').where('pending', '==', true).get()
  ).docs)
    await step(async () => {
      for (const image of (await images.where('hash', '==', ban.id).get())
        .docs) {
        await db
          .doc('picture_notices/' + image.get('uid'))
          .set({ kind: image.get('kind'), at: Timestamp.now() })
        await retire(db, bucket, image)
      }
      await ban.ref.update(
        { pending: false },
        { lastUpdateTime: ban.updateTime },
      )
    })
  for (const wipe of (await db.collection('picture_wipes').get()).docs)
    await step(() => erasePictures(db, bucket, wipe.id))
  for (const image of (await images.where('removed', '==', true).get()).docs)
    await step(() => retire(db, bucket, image))
  const jobs = db.collection('picture_jobs')
  for (const job of (await jobs.where('state', '==', 'cancel').get()).docs)
    await step(async () => {
      await review(db, bucket, job, check)
    })
  // Do not repeatedly list an entire backlog after hitting either limit.
  const day = new Date().toISOString().slice(0, 10)
  const [usage, config, spending] = await Promise.all(
    ['config/picture_usage', 'config/pictures', 'config/spending'].map((key) =>
      db.doc(key).get(),
    ),
  )
  const paused =
    !config.get('enabled') ||
    spending.get('paused') ||
    (usage.get('day') === day && usage.get('count') >= 100)
  const queue = paused
    ? []
    : (await jobs.where('state', '==', 'pending').get()).docs
  // Retry uncertain results behind other submissions so one bad response
  // cannot consume every day's allowance.
  const priority = (job: DocumentSnapshot) =>
    (job.get('attempt') ?? job.get('at')).toMillis()
  let stop = false
  for (const job of queue.sort((a, b) => priority(a) - priority(b))) {
    await step(async () => {
      stop = (await review(db, bucket, job, check)) === 'paused'
    })
    if (stop) break
  }
  const sweep = db.doc('config/picture_cleanup')
  if ((await sweep.get()).get('day') !== day) {
    for (const job of (
      await jobs
        .where('at', '<', Timestamp.fromMillis(Date.now() - 86400000))
        .get()
    ).docs) {
      if (!['pending', 'cancel', 'rejected'].includes(job.get('state')))
        await job.ref.delete({ lastUpdateTime: job.updateTime })
    }
    for (const area of ['waiting', 'approved']) {
      const [files] = await bucket.getFiles({ prefix: area + '/' })
      for (const file of files) {
        if (Date.now() - Date.parse(file.metadata.timeCreated!) < 3600000)
          continue
        const [, uid, key, id] = file.name.split('/')
        const ref =
          area === 'waiting'
            ? jobs.doc(uid)
            : db.doc(imageKey(uid, key as Kind))
        if ((await ref.get()).get('id') !== (id ?? key))
          await dispose(db, bucket, file, hashOf(file.metadata.md5Hash!))
      }
    }
    await sweep.set({ day })
  }
  if (failed) throw Error()
}
