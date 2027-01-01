// Erases one person's account (docs/ACCOUNT_DELETION.md). Runs with Admin SDK
// credentials from a scheduled job, never in a browser, because the security
// rules (rightly) stop a person from deleting other people's copies of their
// votes, comments, old versions and follows. Every step is safe to repeat: a
// run that stops half way is finished by the next one.
//
// The repository is public and so are its job logs: log step names and error
// codes only, never an error message (it can hold account ids and paths).
import { createHash, randomUUID } from 'node:crypto'
import {
  FieldPath,
  FieldValue,
  Timestamp,
  type DocumentReference,
  type Firestore,
} from 'firebase-admin/firestore'
import { retiredPath } from '../src/lib/retiredAddress'
import type { Auth } from 'firebase-admin/auth'
import { getStorage } from 'firebase-admin/storage'
import { erasePictures } from './pictureReview'
import { readOfficial } from './officialAccount'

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
  /** The last pass: also delete the sign-in account. */
  final?: boolean
  log?: (line: string) => void
}

const CHUNK = 100

function chunks<T>(rows: T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size))
  return out
}

/** What the rules compute for the ban copy: SHA-256 of the lower-case email, in hex. */
export function emailHash(email: string): string {
  return createHash('sha256').update(email.toLowerCase()).digest('hex')
}

/** What may be logged about a failure: a short code, never the message. */
export function errorCode(error: unknown): string {
  const e = error as { code?: unknown; name?: unknown }
  return String(e?.code ?? e?.name ?? 'error').slice(0, 60)
}

/** The marker the exporter reads, so the public files and catalog drop the change. */
export function marker(db: Firestore, source: string, id: string) {
  return {
    ref: db.doc(`export_sources/${source}/changes/${id}`),
    data:
      source === 'councils'
        ? { revision: randomUUID(), changed_at: FieldValue.serverTimestamp() }
        : { revision: randomUUID() },
  }
}

export function isLive(data: FirebaseFirestore.DocumentData | undefined) {
  return data?.visibility === 'public' && data?.review_status === 'approved'
}

/** The collection of an item's parent: `agents/x/comments/y` is `agents`. */
function itemOf(ref: DocumentReference) {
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
    ref: DocumentReference
  }[] = []
  for (const collection of ITEM_COLLECTIONS)
    for (const ref of await db.collection(collection).listDocuments())
      rows.push({ collection, id: ref.id, ref })
  return rows
}

/** Queries the job relies on. Run read-only before anything is erased. */
function probes(db: Firestore, uid: string) {
  const queries = [
    ...ITEM_COLLECTIONS.flatMap((c) => [
      db.collection(c).where('owner_uid', '==', uid),
      db.collection(EDITS[c]).where('owner_uid', '==', uid),
      db.collection(VERSIONS[c]).where('owner_uid', '==', uid),
    ]),
    db.collectionGroup('comments').where('author_uid', '==', uid),
    db.collectionGroup('messages').where('author_uid', '==', uid),
    db.collectionGroup('followers').where('follower_uid', '==', uid),
    db.collection('bug_reports').where('uid', '==', uid),
    db.collection('content_reports').where('uid', '==', uid),
    db.collection('handles').where('uid', '==', uid),
    db.collection('safety_reviews').where('owner_uid', '==', uid),
    db.collection('review_requests').where('owner_uid', '==', uid),
    db.collection('moderation_holds').where('owner_uid', '==', uid),
    db.collection('removed_items').where('owner_uid', '==', uid),
  ]
  return queries.map((q) => q.limit(1).get())
}

export async function eraseAccount(
  db: Firestore,
  auth: Auth,
  uid: string,
  options: EraseOptions = {},
): Promise<{ report: Report; problems: string[]; refused?: boolean }> {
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
      problems.push(`${name}: ${errorCode(error)}`)
      log(`Step failed: ${name}: ${errorCode(error)}`)
    }
  }
  async function remove(what: string, ref: DocumentReference) {
    count(what)
    if (!dry) await ref.delete()
  }

  // Admin accounts are never erased by this job, whoever asks.
  if ((await db.doc(`admins/${uid}`).get()).exists) {
    log('Refused: this is an admin account.')
    return { report, problems: [], refused: true }
  }

  // The official account owns the starter items and is never erased, by its
  // id (official_account/current), whether or not it is an admin.
  if ((await readOfficial(db))?.uid === uid) {
    log('Refused: this is the official AgentLemon account.')
    return { report, problems: [], refused: true }
  }

  // Before anything is erased: every query the job needs must work, and the
  // job must be allowed to disable the sign-in. A person whose data was
  // erased but whose sign-in stays is worse off than one who waits.
  let email: string | undefined
  try {
    await Promise.all(probes(db, uid))
  } catch (error) {
    problems.push(`checks before erasing: ${errorCode(error)}`)
    return { report, problems }
  }
  try {
    const user = await auth.getUser(uid)
    email = user.email?.toLowerCase()
    if (!dry) {
      await auth.updateUser(uid, { disabled: true })
      await auth.revokeRefreshTokens(uid)
    }
  } catch (error) {
    if (errorCode(error) !== 'auth/user-not-found') {
      problems.push(`sign-in check: ${errorCode(error)}`)
      return { report, problems }
    }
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
        // The address is never given out again (an empty record, no details).
        const retired = db.doc(await retiredPath(KIND[collection], id))
        // One transaction re-reads the item and goes on only if it is still
        // this person's. The item, its retired address, its export marker
        // and its review notes change together, so an export that runs in
        // between cannot see the item gone with no marker left.
        const done = await db.runTransaction(async (tx) => {
          const fresh = await tx.get(item.ref)
          if (!fresh.exists || fresh.get('owner_uid') !== uid) return false
          tx.delete(item.ref)
          tx.set(retired, {})
          if (isLive(fresh.data())) {
            const m = marker(db, collection, id)
            tx.set(m.ref, m.data)
            const c = marker(db, 'comments', `${collection}_${id}`)
            tx.set(c.ref, c.data)
          }
          for (const extra of [
            `${EDITS[collection]}/${id}`,
            `safety_reviews/${KIND[collection]}_${id}`,
            `review_requests/${KIND[collection]}_${id}`,
            `moderation_holds/${KIND[collection]}_${id}`,
            `removed_items/${KIND[collection]}_${id}`,
          ])
            tx.delete(db.doc(extra))
          tx.set(
            db.doc('moderation_state/verification'),
            {
              verified: FieldValue.arrayRemove(`${KIND[collection]}_${id}`),
              unverified: FieldValue.arrayRemove(`${KIND[collection]}_${id}`),
            },
            { merge: true },
          )
          if (collection !== 'councils')
            tx.set(
              db.doc(`moderation_state/seo_${KIND[collection]}`),
              {
                items: { [id]: FieldValue.delete() },
                failures: { [id]: FieldValue.delete() },
              },
              { merge: true },
            )
          return true
        })
        if (!done) continue
        // Votes, comments, reports, stars and roster checks. Only the
        // subcollections, never the item document itself.
        for (const sub of await item.ref.listCollections())
          await db.recursiveDelete(sub)
      }
      // Edits and snapshots that outlived their item, or never had a live one.
      for (const name of [EDITS[collection], VERSIONS[collection]]) {
        const rows = await db
          .collection(name)
          .where('owner_uid', '==', uid)
          .get()
        for (const row of rows.docs) {
          // An old version of an item deleted earlier: its address is used up.
          const id = String(row.get('id') ?? row.id.split('@')[0])
          const gone = !(await db.doc(`${collection}/${id}`).get()).exists
          if (!dry && gone)
            await db.doc(await retiredPath(KIND[collection], id)).set({})
          await remove(name, row.ref)
        }
      }
    })
  }
  // Review notes, requests and holds that name this owner, including ones for
  // items deleted earlier and for stack names (`stack_<uid>_<id>`).
  await step('review notes', async () => {
    const keys = new Set<string>()
    const rows: DocumentReference[] = []
    for (const name of [
      'safety_reviews',
      'review_requests',
      'moderation_holds',
      'removed_items',
    ]) {
      for (const row of (
        await db.collection(name).where('owner_uid', '==', uid).get()
      ).docs) {
        rows.push(row.ref)
        keys.add(row.id)
      }
    }
    const prefix = `stack_${uid}_`
    const stacks = await db
      .collection('safety_reviews')
      .where(FieldPath.documentId(), '>=', prefix)
      .where(FieldPath.documentId(), '<', `${prefix}\uf8ff`)
      .get()
    for (const row of stacks.docs) {
      rows.push(row.ref)
      keys.add(row.id)
    }
    for (const ref of rows) await remove('review notes', ref)
    if (!dry && keys.size > 0)
      await db.doc('moderation_state/verification').set(
        {
          verified: FieldValue.arrayRemove(...keys),
          unverified: FieldValue.arrayRemove(...keys),
        },
        { merge: true },
      )
  })

  // 2. This person's votes, stars and reports on other people's items. Each
  // item is fixed in a transaction, so a vote cast by someone else at the same
  // moment is never lost from the counter.
  await step('votes and reports on other items', async () => {
    const items = await listItemRefs(db)
    for (const item of items) {
      const votePath = item.ref.collection('votes').doc(uid)
      const starPath = item.ref.collection('stars').doc(uid)
      const reportPath = item.ref.collection('reports').doc(uid)
      const checkPath = item.ref.collection('member_checks').doc(uid)
      const [vote, star, reportDoc] = await db.getAll(
        votePath,
        starPath,
        reportPath,
      )
      if (item.collection === 'councils') {
        count('council roster checks', 0)
        if (!dry) await db.recursiveDelete(checkPath)
      }
      if (!vote!.exists && !star!.exists && !reportDoc!.exists) continue
      if (dry) {
        if (vote!.exists) count('votes')
        if (star!.exists) count('stars')
        if (reportDoc!.exists) count('item reports')
        continue
      }
      await db.runTransaction(async (tx) => {
        const [snap, v, s, r] = await Promise.all([
          tx.get(item.ref),
          tx.get(votePath),
          tx.get(starPath),
          tx.get(reportPath),
        ])
        const take: Record<string, number> = {}
        if (v.exists) {
          if (item.collection === 'agents' && v.get('value') === 'up')
            take.stars = (take.stars ?? 0) + 1
          if (item.collection === 'skills')
            take[v.get('value') === 'up' ? 'thumbs_up' : 'thumbs_down'] = 1
        }
        if (s.exists) take.stars = (take.stars ?? 0) + 1
        if (snap.exists && Object.keys(take).length > 0) {
          const current = (snap.get('stats') ?? {}) as Record<string, number>
          const fixed: Record<string, number> = {}
          for (const [key, by] of Object.entries(take))
            fixed[`stats.${key}`] = Math.max(0, (current[key] ?? 0) - by)
          tx.update(item.ref, fixed)
        }
        if (snap.exists && isLive(snap.data())) {
          const m = marker(db, 'votes', `${item.collection}_${item.id}`)
          tx.set(m.ref, m.data)
        }
        if (v.exists) tx.delete(votePath)
        if (s.exists) tx.delete(starPath)
        if (r.exists) tx.delete(reportPath)
        if (v.exists) count('votes')
        if (s.exists) count('stars')
        if (r.exists) count('item reports')
      })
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
  await step('chat ban', async () => {
    // A chat ban must outlive the account, or deleting it would lift the ban.
    // It is copied to chat_bans/<SHA-256 of the lower-case email>, which the
    // site's rules check when someone with that email posts. Admins list and
    // lift it like any ban. Only the scrambled email is kept, never the email.
    const from = db.doc(`chat_bans/${uid}`)
    // This step is the only place the account's own ban record is deleted, so
    // a failed attempt cannot lose the ban before it is copied.
    if (!email) {
      if ((await from.get()).exists) {
        log('Step skipped: chat ban, no email')
        if (!dry) await from.delete()
      }
      return
    }
    const to = db.doc(`chat_bans/${emailHash(email)}`)
    await db.runTransaction(async (tx) => {
      const [ban, existing] = await Promise.all([tx.get(from), tx.get(to)])
      if (!ban.exists) return
      const endsAt = ban.get('ends_at') as Timestamp | null
      if (endsAt !== null && endsAt.toMillis() <= Date.now()) {
        if (!dry) tx.delete(from)
        return
      }
      count('chat ban kept as a scrambled email')
      if (dry) return
      // If a copy is already there, keep whichever ban lasts longer.
      const old = existing.exists
        ? (existing.get('ends_at') as Timestamp | null)
        : undefined
      const longer =
        old === undefined
          ? endsAt
          : old === null || endsAt === null
            ? null
            : old.toMillis() >= endsAt.toMillis()
              ? old
              : endsAt
      tx.set(to, {
        ends_at: longer,
        created_at: FieldValue.serverTimestamp(),
        created_by: 'account-deletion',
      })
      tx.delete(from)
    })
  })
  await step('room records', async () => {
    for (const room of await db.collection('chat_rooms').listDocuments()) {
      await remove('room records', room.collection('rate_limits').doc(uid))
      await remove('room records', room.collection('mutes').doc(uid))
    }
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

  // 6. Other writings: bug reports, content reports, company workspaces.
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
    // Only the reporter is removed from it: their account id, contact email and
    // typed signature.
    const filed = await db
      .collection('content_reports')
      .where('uid', '==', uid)
      .get()
    for (const row of filed.docs) {
      count('content reports made (made anonymous)')
      if (!dry)
        await row.ref.update({
          uid: FieldValue.delete(),
          contactEmail: '',
          signature: FieldValue.delete(),
        })
    }
    await remove(
      'content reports made (made anonymous)',
      db.doc(`content_report_rate_limits/${uid}`),
    )
    await remove(
      'content reports made (made anonymous)',
      db.doc(`content_report_rate_limits/${uid}_intimate`),
    )
  })
  await step('company workspaces', async () => {
    for (const parent of ['enterprise_orgs', 'enterprise_demos'])
      for (const org of await db.collection(parent).listDocuments()) {
        for (const sub of ['members', 'requests'])
          await remove('company memberships', org.collection(sub).doc(uid))
        if (parent === 'enterprise_demos' && email)
          await remove(
            'company memberships',
            org.collection('invites').doc(email),
          )
      }
    // Their own demo workspace, with its files and invites.
    count('own demo workspace')
    if (!dry) await db.recursiveDelete(db.doc(`enterprise_demos/${uid}`))
    await remove(
      'company memberships',
      db.doc(`enterprise_registrations/${uid}`),
    )
    // Files someone added to a company library stay with the company, and
    // their `creator` field can hold the person's email, until the owner
    // decides (docs/ACCOUNT_DELETION.md, open question 1).
    if (email)
      await remove('test account entry', db.doc(`test_accounts/${email}`))
  })

  await step('profile pictures', async () => {
    if (dry || !(await db.doc('config/pictures').get()).exists) return
    const bucket = getStorage(auth.app).bucket(
      auth.app.options.projectId + '.firebasestorage.app',
    )
    await erasePictures(db, bucket, uid)
    await db.doc('picture_locks/' + uid).delete()
  })

  // 7. Profile, settings and the username, then the sign-in itself.
  await step('profile and settings', async () => {
    for (const path of [
      `profile_details/${uid}`,
      `profile_about/${uid}`,
      `profile_saves/${uid}`,
      `liked/${uid}`,
      `profile_stacks/${uid}`,
      `connector_grants/${uid}`,
      // Last, so a run that stops early never opens a private bio or stack.
      `account_privacy/${uid}`,
    ])
      await remove('profile records', db.doc(path))
    // The username goes only if it is still this person's, and in the same
    // write as the profile, so a failed run cannot free the name and then,
    // on retry, delete someone else's record of it.
    const names = new Set<string>()
    if (handle) names.add(handle)
    for (const row of (
      await db.collection('handles').where('uid', '==', uid).get()
    ).docs)
      names.add(row.id)
    count('profile')
    if (!dry) {
      await db.runTransaction(async (tx) => {
        const refs = [...names].map((n) => db.doc(`handles/${n}`))
        const snaps = await Promise.all(refs.map((r) => tx.get(r)))
        snaps.forEach((snap, i) => {
          if (snap.exists && snap.get('uid') === uid) {
            tx.delete(refs[i]!)
            count('usernames')
          }
        })
        tx.delete(db.doc(`users/${uid}`))
      })
      await db.recursiveDelete(db.doc(`users/${uid}`))
    }
  })

  if (options.final && problems.length === 0) {
    await step('sign-in account', async () => {
      count('sign-in account')
      if (dry) return
      try {
        await auth.deleteUser(uid)
      } catch (error) {
        if (errorCode(error) !== 'auth/user-not-found') throw error
      }
    })
  }
  return { report, problems }
}
