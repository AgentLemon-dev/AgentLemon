import {
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  runTransaction,
  type Firestore,
} from 'firebase/firestore'
import { readPulled } from '../lib/pulled'
import { removedState, type RemovedState } from '../lib/removedItems'
import { splitKey, type CopyKey, type CopyKind } from '../lib/savedCopies'
import { markExportChange } from './firestore'
import { setPulled } from './pulledItems'

// Imported here so the rules tests can load this file outside the browser.
const services = async () =>
  (await import('../lib/firebase')).getFirebaseServices()

/** Approves an unchanged removed agent or skill. Its counts stay as they are. */
export function approveUnchanged(
  db: Firestore,
  kind: 'agent' | 'skill',
  id: string,
) {
  return runTransaction(db, async (tx) => {
    // The rules compare the item with its approved snapshot.
    tx.update(doc(db, `${kind}s`, id), { review_status: 'approved' })
    markExportChange(tx, db, `${kind}s`, id)
  })
}

export interface RemovedRef {
  id: string
  /** The author asked for another look. */
  asked: boolean
}

export interface RemovedItem {
  state: RemovedState
  /** The text that was removed, or null when there is no saved copy of it. */
  removed: Record<string, unknown> | null
}

/** Removed items of one kind: asked ones first, then the newest removals. */
export async function listRemoved(kind: CopyKind): Promise<RemovedRef[]> {
  const { db } = await services()
  const list = await getDocFromServer(doc(db, 'pulled_items', 'current'))
  const ids = [...readPulled(list.data())]
    .map((key) => splitKey(key as CopyKey))
    .filter((key) => key.kind === kind)
    .map(({ id }) => id)
    .reverse()
  // One read each: takedowns are rare, and requests cannot be listed.
  const refs = await Promise.all(
    ids.map(async (id) => ({
      id,
      asked: (
        await getDocFromServer(doc(db, 'review_requests', `${kind}_${id}`))
      ).exists(),
    })),
  )
  return refs.sort((a, b) => Number(b.asked) - Number(a.asked))
}

export async function loadRemoved(
  kind: CopyKind,
  id: string,
): Promise<RemovedItem> {
  const { db, auth } = await services()
  let hidden = false
  const [note, item] = await Promise.all([
    getDoc(doc(db, 'removed_items', `${kind}_${id}`)),
    getDocFromServer(doc(db, `${kind}s`, id)).catch((error) => {
      if ((error as { code?: string }).code !== 'permission-denied') throw error
      hidden = true
      return null
    }),
  ])
  const data = item?.data() ?? null
  const noted = (note.data()?.version as string | undefined) ?? null
  const version = noted ?? (data?.version as string | undefined)
  const snapshot = version
    ? ((
        await getDocFromServer(doc(db, `${kind}_versions`, `${id}@${version}`))
      ).data() ?? null)
    : null
  const state = removedState({
    item: data,
    snapshot,
    noted,
    hidden,
    reviewer: auth.currentUser?.uid ?? '',
  })
  return {
    state,
    // Older takedowns with a changed item: that text may not be the removed one.
    removed: state === 'unknown' ? null : snapshot,
  }
}

/** Puts the removed version back up and unlocks every saved copy of it. */
export async function restoreRemoved(
  kind: CopyKind,
  id: string,
  state: 'restore' | 'unlock',
): Promise<void> {
  const { db } = await services()
  if (state === 'restore') {
    if (kind === 'council') {
      // Councils also re-check every member before approval.
      const { councilStore } = await import('./councilStore')
      await (await councilStore()).review(id, 'approved', false)
    } else await approveUnchanged(db, kind, id)
  }
  await setPulled(kind, id, false)
  // Restore approves directly, so no review run rebuilds the public files.
  const { wakeExport } = await import('./wakeJobs')
  wakeExport()
}

/** Closes the author's request. Nothing else changes. */
export async function keepRemoved(kind: CopyKind, id: string): Promise<void> {
  const { db } = await services()
  await deleteDoc(doc(db, 'review_requests', `${kind}_${id}`))
}
