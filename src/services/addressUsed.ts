/**
 * Is a web address already used? Someone holds it, whoever they are and
 * however they share it, or an item there was deleted. The public catalog
 * only lists public items, so an address box cannot answer this from it.
 */
import { doc, getDocFromServer, type Firestore } from 'firebase/firestore'
import type { RetiredKind } from '../lib/retiredAddress'
import { retiredRef } from './retiredAddresses'

export async function addressUsed(
  db: Firestore,
  kind: RetiredKind,
  id: string,
): Promise<boolean> {
  const [retired, held] = await Promise.all([
    retiredRef(db, kind, id).then(getDocFromServer),
    getDocFromServer(doc(db, `${kind}s`, id)).then(
      (item) => item.exists(),
      // A missing item can be read, so a refusal means someone else's.
      (error: unknown) => {
        if ((error as { code?: string }).code === 'permission-denied')
          return true
        throw error
      },
    ),
  ])
  return held || retired.exists()
}
