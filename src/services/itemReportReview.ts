import { doc, getDocFromServer } from 'firebase/firestore'
import { getFirebaseServices } from '@/lib/firebase'
import { offerPull, releasePull } from './pulledItems'
import { clearHold, deleteItemReports, type ReportKind } from './ratings'

/** Resolve an item through the same review stores in both admin report views. */
export async function reviewReportedItem(
  kind: ReportKind,
  id: string,
  status: 'approved' | 'rejected',
) {
  const { auth, db } = getFirebaseServices()
  const collection =
    kind === 'council' ? 'councils' : kind === 'skill' ? 'skills' : 'agents'
  const item = await getDocFromServer(doc(db, collection, id))
  if (!item.exists())
    throw new Error('This item is no longer available to review.')
  if (!auth.currentUser || item.get('owner_uid') === auth.currentUser.uid)
    throw new Error('Another admin must review your item.')

  if (kind === 'agent') {
    const { reviewAgent } = await import('./agents')
    await reviewAgent(id, status)
  } else if (kind === 'skill') {
    const { reviewSkill } = await import('./skills')
    await reviewSkill(id, status)
  } else {
    const { councilStore } = await import('./councilStore')
    await (await councilStore()).review(id, status, false)
  }
  if (status === 'rejected') await offerPull(kind, id)
  else await releasePull(kind, id)
  await deleteItemReports(db, kind, id)
  await clearHold(db, kind, id)
}
