// Erases one person's account (docs/ACCOUNT_DELETION.md). Runs with Admin SDK
// credentials from a scheduled job, never in a browser, because the security
// rules (rightly) stop a person from deleting other people's copies of their
// votes, comments, old versions and follows. Every step is safe to repeat: a
// run that stops half way is finished by the next one.
import { randomUUID } from 'node:crypto'
import { FieldValue, type Firestore } from 'firebase-admin/firestore'
import type { Auth } from 'firebase-admin/auth'

export type ItemCollection = 'agents' | 'skills' | 'councils'
export const ITEM_COLLECTIONS: readonly ItemCollection[] = [
  'agents',
  'skills',
  'councils',
]
const KIND: Record<ItemCollection, 'agent' | 'skill' | 'council'> = {
  agents: 'agent',
  skills: 'skill',
  councils: 'council',
}
const EDITS: Record<ItemCollection, string> = {
  agents: 'agent_edits',
  skills: 'skill_edits',
  councils: 'council_edits',
}
export const VERSIONS: Record<ItemCollection, string> = {
  agents: 'agent_versions',
  skills: 'skill_versions',
  councils: 'council_versions',
}

export type Report = Record<string, number>

export interface EraseOptions {
  /** Count what would go and change nothing. */
  dryRun?: boolean
  log?: (line: string) => void
}

const CHUNK = 100

function chunks<T>(rows: T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size))
  return out
}

/** The marker the exporter reads, so the public files and catalog drop the change. */
function marker(db: Firestore, source: string, id: string) {
  return {
    ref: db.doc(`export_sources/${source}/changes/${id}`),
    data:
      source === 'councils'
        ? { revision: randomUUID(), changed_at: FieldValue.serverTimestamp() }
        : { revision: randomUUID() },
  }
}

function isLive(data: FirebaseFirestore.DocumentData | undefined) {
  return data?.visibility === 'public' && data?.review_status === 'approved'
}

/** The collection of an item's parent: `agents/x/comments/y` is `agents`. */
function itemOf(ref: FirebaseFirestore.DocumentReference) {
  const item = ref.parent.parent
  if (!item || !ITEM_COLLECTIONS.includes(item.parent.id as ItemCollection))
    return null
  return {
    collection: item.parent.id as ItemCollection,
    id: item.id,
    ref: item,
  }
}

/** Every item id, including ones whose own document is gone but still has subcollections. */
export async function listItemRefs(db: Firestore) {
  const rows: {
    collection: ItemCollection
    id: string
    ref: FirebaseFirestore.DocumentReference
  }[] = []
  for (const collection of ITEM_COLLECTIONS)
    for (const ref of await db.collection(collection).listDocuments())
      rows.push({ collection, id: ref.id, ref })
  return rows
}

export async function eraseAccount(
  db: Firestore,
  auth: Auth,
  uid: string,
  options: EraseOptions = {},
): Promise<{ report: Report; problems: string[] }> {
  const dry = options.dryRun === true
  const log = options.log ?? (() => {})
  const report: Report = {}
  const problems: string[] = []
  const count = (what: string, n = 1) => {
    report[what] = (report[what] ?? 0) + n
  }
  async function step(name: string, run: () => Promise<void>) {
    try {
      await run()
    } catch (error) {
      problems.push(`${name}: ${(error as Error).message}`)
      log(`Step failed: ${name}: ${(error as Error).message}`)
    }
  }
  async function remove(
    what: string,
    ref: FirebaseFirestore.DocumentReference,
  ) {
    count(what)
    if (!dry) await ref.delete()
  }

  const profile = await db.doc(`users/${uid}`).get()
  const handle = profile.exists
    ? (profile.get('handle') as string | undefined)
    : undefined

  // 1. Things this person owns: items, pending edits, old versions, reviews.
  for (const collection of ITEM_COLLECTIONS) {
    await step(`own ${collection}`, async () => {
      const owned = await db
        .collection(collection)
        .where('owner_uid', '==', uid)
        .get()
      for (const item of owned.docs) {
        const id = item.id
        count(collection)
        if (dry) continue
        const batch = db.batch()
        if (isLive(item.data())) {
          const m = marker(db, collection, id)
          batch.set(m.ref, m.data)
          const c = marker(db, 'comments', `${collection}_${id}`)
          batch.set(c.ref, c.data)
        }
        await batch.commit()
        // Votes, comments, reports, stars and roster checks go with it.
        await db.recursiveDelete(item.ref)
        for (const extra of [
          `${EDITS[collection]}/${id}`,
          `safety_reviews/${KIND[collection]}_${id}`,
          `review_requests/${KIND[collection]}_${id}`,
          `moderation_holds/${KIND[collection]}_${id}`,
        ])
          await db.doc(extra).delete()
        for (const seo of [
          'moderation_state/seo_skill',
          'moderation_state/seo_agent',
        ])
          if (seo.endsWith(KIND[collection]))
            await db.doc(seo).set(
              {
                items: { [id]: FieldValue.delete() },
                failures: { [id]: FieldValue.delete() },
              },
              { merge: true },
            )
      }
      // Edits and snapshots that outlived their item, or never had a live one.
      for (const name of [EDITS[collection], VERSIONS[collection]]) {
        const rows = await db
          .collection(name)
          .where('owner_uid', '==', uid)
          .get()
        for (const row of rows.docs) await remove(name, row.ref)
      }
    })
  }

  // 2. This person's votes, stars and reports on other people's items.
  await step('votes and reports on other items', async () => {
    const items = await listItemRefs(db)
    for (const group of chunks(items, 50)) {
      const refs = group.flatMap((i) => [
        i.ref.collection('votes').doc(uid),
        i.ref.collection('stars').doc(uid),
        i.ref.collection('reports').doc(uid),
      ])
      const snaps = await db.getAll(...refs)
      for (let n = 0; n < group.length; n += 1) {
        const item = group[n]!
        const [vote, star, reportDoc] = [
          snaps[n * 3]!,
          snaps[n * 3 + 1]!,
          snaps[n * 3 + 2]!,
        ]
        if (!vote.exists && !star.exists && !reportDoc.exists) continue
        // Counters that the removed vote or star had added, to take back.
        const take: Record<string, number> = {}
        const batch = db.batch()
        if (vote.exists) {
          count('votes')
          if (item.collection === 'agents' && vote.get('value') === 'up')
            take.stars = (take.stars ?? 0) + 1
          if (item.collection === 'skills')
            take[vote.get('value') === 'up' ? 'thumbs_up' : 'thumbs_down'] = 1
          batch.delete(vote.ref)
        }
        if (star.exists) {
          count('stars')
          take.stars = (take.stars ?? 0) + 1
          batch.delete(star.ref)
        }
        if (reportDoc.exists) {
          count('item reports')
          batch.delete(reportDoc.ref)
        }
        if (dry) continue
        const snap = await item.ref.get()
        // A vote on a vanished item has no counter left to correct.
        if (snap.exists && Object.keys(take).length > 0) {
          const current = (snap.get('stats') ?? {}) as Record<string, number>
          const fixed: Record<string, number> = {}
          for (const [key, by] of Object.entries(take))
            fixed[`stats.${key}`] = Math.max(0, (current[key] ?? 0) - by)
          batch.update(item.ref, fixed)
        }
        if (isLive(snap.data())) {
          const m = marker(db, 'votes', `${item.collection}_${item.id}`)
          batch.set(m.ref, m.data)
        }
        await batch.commit()
      }
    }
  })

  // 3. Comments on other people's items. The whole document goes, not just the text.
  await step('comments', async () => {
    const mine = await db
      .collectionGroup('comments')
      .where('author_uid', '==', uid)
      .get()
    for (const row of mine.docs) {
      const item = itemOf(row.ref)
      count('comments')
      if (dry) continue
      const batch = db.batch()
      batch.delete(row.ref)
      if (item && isLive((await item.ref.get()).data())) {
        const m = marker(db, 'comments', `${item.collection}_${item.id}`)
        batch.set(m.ref, m.data)
      }
      await batch.commit()
    }
  })

  // 4. Rooms: messages, reports made, mutes and the post-rate record.
  await step('room messages', async () => {
    const mine = await db
      .collectionGroup('messages')
      .where('author_uid', '==', uid)
      .get()
    for (const row of mine.docs) await remove('room messages', row.ref)
  })
  await step('room reports', async () => {
    // A report's id is its reporter, and it holds no field to search, so scan the (small) set.
    const all = await db.collectionGroup('chat_reports').get()
    for (const row of all.docs)
      if (row.id === uid) await remove('room reports', row.ref)
  })
  await step('room records', async () => {
    for (const room of await db.collection('chat_rooms').listDocuments()) {
      await remove('room records', room.collection('rate_limits').doc(uid))
      await remove('room records', room.collection('mutes').doc(uid))
    }
    await remove('room records', db.doc(`chat_bans/${uid}`))
  })

  // 5. Follows, in both directions, and what other people recorded about this person.
  await step('follows', async () => {
    const following = await db
      .collectionGroup('followers')
      .where('follower_uid', '==', uid)
      .get()
    for (const row of following.docs) await remove('follows', row.ref)
    const users = await db.collection('users').listDocuments()
    for (const group of chunks(users, 100)) {
      const refs = group.flatMap((u) => [
        u.collection('chat_blocks').doc(uid),
        u.collection('relationships').doc(uid),
      ])
      for (const snap of await db.getAll(...refs))
        if (snap.exists) await remove('blocks and old friend links', snap.ref)
    }
  })

  // 6. Other writings: bug reports, company workspace membership, requests.
  await step('bug reports', async () => {
    const rows = await db
      .collection('bug_reports')
      .where('uid', '==', uid)
      .get()
    for (const row of rows.docs) await remove('bug reports', row.ref)
    await remove('bug reports', db.doc(`bug_report_rate_limits/${uid}`))
  })
  await step('content reports', async () => {
    // A report is a notice the operators may need to keep, so its text stays.
    // Only the reporter is removed from it: their account id and contact email.
    const filed = await db
      .collection('content_reports')
      .where('uid', '==', uid)
      .get()
    for (const row of filed.docs) {
      count('content reports made (made anonymous)')
      if (!dry)
        await row.ref.update({ uid: FieldValue.delete(), contactEmail: '' })
    }
    await remove(
      'content reports made (made anonymous)',
      db.doc(`content_report_rate_limits/${uid}`),
    )
  })
  await step('company workspaces', async () => {
    for (const parent of ['enterprise_orgs', 'enterprise_demos'])
      for (const org of await db.collection(parent).listDocuments())
        for (const sub of ['members', 'requests'])
          await remove('company memberships', org.collection(sub).doc(uid))
    await remove(
      'company memberships',
      db.doc(`enterprise_registrations/${uid}`),
    )
    // Files someone added to a company workspace stay with the company until
    // the owner decides otherwise (docs/ACCOUNT_DELETION.md, open question).
  })

  // 7. Profile, settings and the username, then the sign-in itself.
  await step('profile and settings', async () => {
    for (const path of [
      `account_privacy/${uid}`,
      `profile_details/${uid}`,
      `profile_saves/${uid}`,
      `profile_stacks/${uid}`,
      `connector_grants/${uid}`,
    ])
      await remove('profile records', db.doc(path))
    for (const row of (
      await db.collection('handles').where('uid', '==', uid).get()
    ).docs)
      await remove('usernames', row.ref)
    if (handle) await remove('usernames', db.doc(`handles/${handle}`))
    count('profile')
    if (!dry) await db.recursiveDelete(db.doc(`users/${uid}`))
  })

  if (problems.length === 0) {
    await step('sign-in account', async () => {
      count('sign-in account')
      if (dry) return
      try {
        await auth.deleteUser(uid)
      } catch (error) {
        if ((error as { code?: string }).code !== 'auth/user-not-found')
          throw error
      }
    })
  }
  return { report, problems }
}
