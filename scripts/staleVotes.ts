// Deleting an item leaves its votes behind. Publish a new item at the same
// address before the weekly cleanup and those votes sit under it: the new
// count starts at 0, so the old voter can neither take the vote back nor
// change it (the rules refuse a count below 0). This removes them.
//
// A vote goes only when both are true:
//   - it was last written before this item document was created, and
//   - the stored count does not include it (more votes than the count).
// The second check matters after a restored backup, which writes items and
// votes afresh, so a real vote can look older than its item. No stored count
// is changed: a leftover vote was never in the new item's count.
import {
  FieldValue,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase-admin/firestore'

export type VotedCollection = 'agents' | 'skills'

export async function dropStaleVotes(
  db: Firestore,
  collection: VotedCollection,
  id: string,
  options: { apply: boolean } = { apply: true },
): Promise<number> {
  const ref = db.doc(`${collection}/${id}`)
  const up = ref.collection('votes').where('value', '==', 'up')
  const down = ref.collection('votes').where('value', '==', 'down')
  const agent = collection === 'agents'
  return db.runTransaction(async (tx) => {
    const item = await tx.get(ref)
    if (!item.exists) return 0
    const born = item.createTime!.toMillis()
    const count = (field: string) => Number(item.get(`stats.${field}`) ?? 0)

    // Count first: an item with nothing extra costs no document reads.
    const ups = (await tx.get(up.count())).data().count
    const stars = agent
      ? (await tx.get(ref.collection('stars').count())).data().count
      : 0
    // Agents store no down count, and a leftover down vote there can still be
    // changed or taken back, so it is left alone.
    const downs = agent ? 0 : (await tx.get(down.count())).data().count
    const extraUp = ups + stars - count(agent ? 'stars' : 'thumbs_up')
    const extraDown = agent ? 0 : downs - count('thumbs_down')
    if (extraUp <= 0 && extraDown <= 0) return 0

    // Oldest vote first: after a restore every vote looks older than the item,
    // and the stored date still tells a leftover from a later, real vote.
    const cast = (row: DocumentSnapshot): number =>
      row.get('created_at')?.toMillis() ?? 0
    const older = (rows: DocumentSnapshot[], extra: number) =>
      rows
        .filter((row) => row.updateTime!.toMillis() < born)
        .sort((a, b) => cast(a) - cast(b))
        .slice(0, Math.max(0, extra))
    const liked = older(
      extraUp > 0
        ? [
            ...(await tx.get(up)).docs,
            ...(agent ? (await tx.get(ref.collection('stars'))).docs : []),
          ]
        : [],
      // One transaction holds at most 500 writes; the rest go next time.
      Math.min(extraUp, 200),
    )
    const disliked = older(
      extraDown > 0 ? (await tx.get(down)).docs : [],
      Math.min(extraDown, 100),
    )
    // The old like also put the item on the voter's Liked list.
    const lists = liked.length
      ? await tx.getAll(...liked.map((row) => db.doc(`liked/${row.id}`)))
      : []

    const stale = [...liked, ...disliked]
    if (options.apply) {
      for (const row of stale) tx.delete(row.ref)
      const key = `${agent ? 'agent' : 'skill'}:${id}`
      for (const list of lists)
        if (list.exists)
          tx.update(list.ref, { items: FieldValue.arrayRemove(key) })
    }
    return stale.length
  })
}
