import {
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import { getFirebaseServices } from '@/lib/firebase'
import { useEmulators } from '@/lib/firebaseAuthInstance'
import type { Kind } from '@/lib/pictureFormat'
import { wakeJobs } from './wakeJobs'

export const live = (uid: string, kind: Kind) => `picture_images/${uid}_${kind}`
export function watch(
  path: string,
  callback: (data: Record<string, unknown>) => void,
) {
  return onSnapshot(
    doc(getFirebaseServices().db, path),
    { includeMetadataChanges: true },
    (snap) => {
      callback(
        snap.metadata.fromCache ? {} : (snap.data() ?? { missing: true }),
      )
    },
    () => callback({}),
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
export async function sendPicture(uid: string, kind: Kind, blob: Blob) {
  const { db } = getFirebaseServices()
  const job = doc(db, 'picture_jobs', uid)
  const id = crypto.randomUUID().replaceAll('-', '')
  await runTransaction(db, async (t) => {
    const old = (await t.get(job)).data()
    const today = Math.floor(Date.now() / 86400000)
    const count =
      old && Math.floor(old.at.toMillis() / 86400000) === today
        ? old.count + 1
        : 1
    t.set(job, { id, kind, count, at: serverTimestamp(), state: 'pending' })
  })
  try {
    const { api, file } = await object(`waiting/${uid}/${id}`)
    await api.uploadBytes(file, blob, {
      contentType: 'image/jpeg',
      cacheControl: 'private, no-store',
    })
  } catch {
    await runTransaction(db, async (t) => {
      const data = (await t.get(job)).data()
      if (data?.id === id && data.state === 'pending')
        t.update(job, { state: 'cancel' })
    })
    throw Error()
  } finally {
    wakeJobs({ kind: 'picture' })
  }
}
export async function removePicture(uid: string, kind: Kind) {
  const { db } = getFirebaseServices()
  const job = doc(db, 'picture_jobs', uid),
    image = doc(db, live(uid, kind))
  await runTransaction(db, async (t) => {
    const data = (await t.get(job)).data()
    const current = await t.get(image)
    if (data?.kind === kind && data.state === 'pending')
      t.update(job, { state: 'cancel' })
    if (current.exists()) t.update(image, { removed: true })
  })
  wakeJobs({ kind: 'picture', id: kind })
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
