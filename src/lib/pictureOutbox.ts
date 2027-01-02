import type { Kind } from './pictureFormat'

/**
 * Pictures someone pressed Send on that the server has not accepted yet. Only
 * one picture per person is checked at a time, so a second one waits here and
 * survives a reload. It stays in this browser, and is cleared on sign-out.
 */
export interface StoredUpload {
  id: string
  kind: Kind
  /** The JPEG. Bytes, because Safari can refuse to store a Blob. */
  bytes: ArrayBuffer
  /** The approved picture it replaces, to recognize the new one later. */
  before?: string
  at: number
}

const STORE = 'pictures'
// A blocked or broken database must not hold up the page.
const LIMIT = 2000

let opening: Promise<IDBDatabase> | undefined
function open() {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('agentlemon-picture-outbox', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      db.onclose = () => (opening = undefined)
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? Error())
  }).catch((error: unknown) => {
    opening = undefined
    throw error
  })
  return opening
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const work = open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode)
        const request = action(t.objectStore(STORE))
        t.oncomplete = () => resolve(request.result)
        t.onabort = () => reject(t.error ?? Error())
      }),
  )
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Error('Storage timed out')), LIMIT)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

const key = (uid: string, kind: Kind) => uid + '/' + kind

export const keepUpload = (uid: string, upload: StoredUpload) =>
  run('readwrite', (store) => store.put(upload, key(uid, upload.kind)))

export const keptUpload = (uid: string, kind: Kind) =>
  run<StoredUpload | undefined>('readonly', (store) =>
    store.get(key(uid, kind)),
  )

/**
 * One tab at a time per account: every open tab shows the same waiting
 * picture, and only one of them may send it. Freed when a tab closes.
 */
export const oneTabAtATime = (
  uid: string,
  work: () => Promise<void>,
): Promise<void> =>
  'locks' in navigator
    ? navigator.locks.request('agentlemon-picture-' + uid, work)
    : work()

/** With an id, a newer picture kept under the same kind is left alone. */
export async function dropUpload(uid: string, kind: Kind, id?: string) {
  if (id && (await keptUpload(uid, kind))?.id !== id) return
  await run('readwrite', (store) => store.delete(key(uid, kind)))
}

/** Oldest first, the order they were sent in. */
export async function keptUploads(uid: string) {
  const kept = await Promise.all([
    keptUpload(uid, 'photo'),
    keptUpload(uid, 'banner'),
  ])
  return kept
    .filter((item): item is StoredUpload => item?.bytes instanceof ArrayBuffer)
    .sort((a, b) => a.at - b.at)
}

/** The next person at this computer must not find someone else's picture. */
export async function clearUploads(exceptUid?: string) {
  const keys = await run('readonly', (store) => store.getAllKeys())
  for (const found of keys)
    if (!exceptUid || !String(found).startsWith(exceptUid + '/'))
      await run('readwrite', (store) => store.delete(found))
}
