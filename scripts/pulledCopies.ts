// Copies of pulled items that were already shared (README section 4,
// 2026-12-29). The site locks a copy, but one shared or published before the
// pull would stay open to others. This sets those copies back to private, the
// same write the owner's "Only me" choice makes. It never deletes a copy. It
// does delete an edit of that copy waiting for review, because approving it
// could publish the copy again. After UNLOCK, owners share again themselves.
// It reads each person's private saved-copies record to find them.
//
// It runs for two hours after the pulled list changes, and once more each day
// in case the job was down for all of that. The rest of the time it costs one
// read a run. The job starts every 5 minutes, so a later run tries again
// whatever failed.
// Sharing a locked copy afterwards is refused by the site itself.
import { randomUUID } from 'node:crypto'
import type { Firestore } from 'firebase-admin/firestore'
import { lockedCopies, readPulled } from '../src/lib/pulled.ts'
import {
  splitKey,
  type CopyKey,
  type SavedCopiesDoc,
} from '../src/lib/savedCopies.ts'

export const SWEEP_WINDOW_MS = 2 * 60 * 60 * 1000

/** The daily pass: the first ten minutes of 09:00 UTC. */
function dailyPass(now: number) {
  const at = new Date(now)
  return at.getUTCHours() === 9 && at.getUTCMinutes() < 10
}

const PLACES = {
  agent: ['agents', 'agent_edits'],
  skill: ['skills', 'skill_edits'],
  council: ['councils', 'council_edits'],
} as const

/** Null when there was nothing to hide, else whether it had been live. */
function hide(db: Firestore, uid: string, key: CopyKey) {
  const { kind, id } = splitKey(key)
  const [live, edits] = PLACES[kind]
  const item = db.doc(`${live}/${id}`)
  return db.runTransaction(async (tx) => {
    const now = (await tx.get(item)).data()
    // The record is the person's own writing: only their items count.
    if (!now || now.owner_uid !== uid || now.visibility === 'private')
      return null
    const wasLive =
      now.visibility === 'public' && now.review_status === 'approved'
    tx.update(item, { visibility: 'private', review_status: 'pending' })
    tx.delete(db.doc(`${edits}/${id}`))
    if (wasLive)
      tx.set(db.doc(`export_sources/${live}/changes/${id}`), {
        revision: randomUUID(),
      })
    return wasLive
  })
}

export async function hidePulledCopies(
  db: Firestore,
  now = Date.now(),
): Promise<{ hidden: number; published: number; failed: number }> {
  const done = { hidden: 0, published: 0, failed: 0 }
  const list = (await db.doc('pulled_items/current').get()).data()
  const pulled = readPulled(list)
  if (pulled.size === 0) return done
  const age = now - Date.parse(String(list?.updated_at))
  if (age > SWEEP_WINDOW_MS && !dailyPass(now)) return done
  const users = await db.collection('users').select().get()
  const refs = users.docs.map((user) =>
    db.doc(`users/${user.id}/private/saved_copies`),
  )
  for (let start = 0; start < refs.length; start += 300) {
    for (const saved of await db.getAll(...refs.slice(start, start + 300))) {
      if (!saved.exists) continue
      const uid = saved.ref.parent.parent!.id
      // One bad record or write must not stop everyone after it.
      let keys: ReadonlySet<CopyKey>
      try {
        keys = lockedCopies(saved.data() as SavedCopiesDoc, pulled)
      } catch {
        done.failed += 1
        continue
      }
      for (const key of keys) {
        try {
          const published = await hide(db, uid, key)
          if (published === null) continue
          done.hidden += 1
          if (published) done.published += 1
        } catch {
          done.failed += 1
        }
      }
    }
  }
  return done
}
