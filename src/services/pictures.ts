import {
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import { getFirebaseServices } from '@/lib/firebase'
import { useEmulators } from '@/lib/firebaseAuthInstance'
import {
  PICTURE_DAILY_LIMIT,
  PICTURE_UPLOAD_WAIT,
  PICTURES_A_DAY,
  sentToday,
} from '@/lib/pictureFormat'
import type { Kind } from '@/lib/pictureFormat'
import { wakeJobs } from './wakeJobs'

export const live = (uid: string, kind: Kind) => `picture_images/${uid}_${kind}`
export function watch(
  path: string,
  callback: (data: Record<string, unknown> | undefined) => void,
) {
  return onSnapshot(
    doc(getFirebaseServices().db, path),
    { includeMetadataChanges: true },
    (snap) => {
      callback(
        snap.metadata.fromCache
          ? undefined
          : (snap.data() ?? { missing: true }),
      )
    },
    () => callback(undefined),
  )
}

let storage: import('firebase/storage').FirebaseStorage | undefined
async function object(path: string) {
  const api = await import('firebase/storage')
  const { app } = getFirebaseServices().db
  if (!storage) {
    storage = api.getStorage(
      app,
      `gs://${app.options.projectId}.firebasestorage.app`,
    )
    if (useEmulators) api.connectStorageEmulator(storage, '127.0.0.1', 9199)
  }
  return { api, file: api.ref(storage, path) }
}
export async function loadPicture(uid: string, kind: Kind, id: string) {
  const { api, file } = await object(`approved/${uid}/${kind}/${id}`)
  return api.getBlob(file)
}

export async function loadWaitingPicture(uid: string, id: string) {
  const { auth } = getFirebaseServices()
  if (auth.currentUser?.uid !== uid) throw Error()
  const { api, file } = await object(`waiting/${uid}/${id}`)
  return api.getBlob(file)
}

/** Never cancel a replacement ticket or a decision the reviewer already made. */
export async function cancelPicture(uid: string, id: string) {
  const { db } = getFirebaseServices()
  const job = doc(db, 'picture_jobs', uid)
  const cancelled = await runTransaction(db, async (t) => {
    const data = (await t.get(job)).data()
    if (data?.id !== id || data.state !== 'pending') return false
    t.update(job, { state: 'cancel' })
    return true
  })
  if (cancelled) wakeJobs({ kind: 'picture' })
}

/**
 * Asks for a ticket, then uploads to it. Calling it again with the same id
 * finishes a ticket whose upload was cut off, for example by a reload.
 */
export async function sendPicture(
  uid: string,
  kind: Kind,
  blob: Blob,
  id = crypto.randomUUID().replaceAll('-', ''),
) {
  const { db } = getFirebaseServices()
  const job = doc(db, 'picture_jobs', uid)
  let resumed = false
  const busy = (data?: { state?: unknown }) =>
    data?.state === 'pending' || data?.state === 'cancel'
  await runTransaction(db, async (t) => {
    const old = (await t.get(job)).data()
    if (old?.state === 'pending' && old.id === id) {
      resumed = true
      return
    }
    resumed = false
    if (busy(old)) throw new Error(PICTURE_UPLOAD_WAIT)
    const count = (old ? sentToday(old.count, old.at.toMillis()) : 0) + 1
    if (count > PICTURES_A_DAY) throw new Error(PICTURE_DAILY_LIMIT)
    t.set(job, { id, kind, count, at: serverTimestamp(), state: 'pending' })
  }).catch(async (reason: unknown) => {
    // Another device can take the turn between the read and the write. The
    // rules then refuse this ticket, which only means it has to wait.
    const code = reason instanceof Error && 'code' in reason && reason.code
    if (code === 'permission-denied' && busy((await getDoc(job)).data()))
      throw new Error(PICTURE_UPLOAD_WAIT)
    throw reason
  })
  try {
    const { api, file } = await object(`waiting/${uid}/${id}`)
    await api.uploadBytes(file, blob, {
      contentType: 'image/jpeg',
      cacheControl: 'private, no-store',
    })
  } catch {
    // It may have arrived all the same, from before a reload or another tab.
    // The rules refuse a second copy, so never cancel one that is there.
    const arrived = await loadWaitingPicture(uid, id).then(
      () => true,
      () => false,
    )
    if (!arrived) {
      await cancelPicture(uid, id)
      // An old ticket can run out. The picture then asks for a new one.
      throw Error(resumed ? PICTURE_UPLOAD_WAIT : undefined)
    }
  }
  wakeJobs({ kind: 'picture' })
}
export async function removePicture(uid: string, kind: Kind) {
  const { db } = getFirebaseServices()
  const job = doc(db, 'picture_jobs', uid),
    image = doc(db, live(uid, kind))
  const cancelled = await runTransaction(db, async (t) => {
    const data = (await t.get(job)).data()
    const current = await t.get(image)
    const pending = data?.kind === kind && data.state === 'pending'
    if (pending) t.update(job, { state: 'cancel' })
    if (current.exists()) t.update(image, { removed: true })
    return pending
  })
  // A first upload has no approved image for the dispatcher to look up.
  wakeJobs(cancelled ? { kind: 'picture' } : { kind: 'picture', id: kind })
}
export async function takeDown(
  uid: string,
  kind: Kind,
  hash: string,
  locked: boolean,
) {
  const { db } = getFirebaseServices()
  await runTransaction(db, async (batch) => {
    const current = await batch.get(doc(db, live(uid, kind)))
    if (current.data()?.hash !== hash || current.data()?.removed) throw Error()
    batch.set(doc(db, 'picture_bans', hash), { locked, pending: true })
    if (locked) batch.set(doc(db, 'picture_locks', uid), { locked: true })
  })
  wakeJobs({ kind: 'picture', id: 'admin' })
}
export async function enablePictures(enabled: boolean) {
  await setDoc(doc(getFirebaseServices().db, 'config/pictures'), { enabled })
}
