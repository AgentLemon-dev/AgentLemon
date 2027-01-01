/**
 * Reading and writing used-up web addresses (src/lib/retiredAddress.ts) with
 * the signed-in person's own permissions.
 */
import { doc, type Firestore, type Transaction } from 'firebase/firestore'
import { retiredPath, type RetiredKind } from '../lib/retiredAddress'

export async function retiredRef(db: Firestore, kind: RetiredKind, id: string) {
  return doc(db, await retiredPath(kind, id))
}

/**
 * Inside the transaction that deletes an item: retire its address. The rules
 * refuse a delete without this. The record's name cannot be turned back into
 * the id, so the rules read the id from the owner's private `address_retiring`
 * note, written in the same commit. Call `read` before the first write.
 */
export async function retirement(
  tx: Transaction,
  db: Firestore,
  uid: string,
  kind: RetiredKind,
  id: string,
) {
  const record = await retiredRef(db, kind, id)
  const retired = (await tx.get(record)).exists()
  return () => {
    // Already retired (an item put back from a backup): nothing to add.
    if (retired) return
    tx.set(doc(db, 'users', uid, 'private', 'address_retiring'), { kind, id })
    tx.set(record, {})
  }
}
