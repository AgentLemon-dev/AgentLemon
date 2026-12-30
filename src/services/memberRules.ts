/**
 * Member rules: what a company switched off for its email domain, the record
 * of who changed what, and taking a member's public item down.
 * `firestore.rules` decides all of it; see docs/ENTERPRISE.md.
 */
import {
  collection,
  deleteField,
  doc,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
  type Firestore,
  type QueryDocumentSnapshot,
} from 'firebase/firestore'
import { isMemberFeature, type MemberFeature } from '../lib/memberRules'
import { markExportChange } from './firestore'

const rulesRef = (db: Firestore, domain: string) =>
  doc(db, 'enterprise_orgs', domain, 'settings', 'member_rules')

const offIn = (data: { off?: unknown } | undefined): MemberFeature[] =>
  Array.isArray(data?.off) ? data.off.filter(isMemberFeature) : []

/** Calls back with what is off, now and after each change. */
export function watchMemberRules(
  db: Firestore,
  domain: string,
  onChange: (off: MemberFeature[]) => void,
  onError: () => void,
) {
  return onSnapshot(
    rulesRef(db, domain),
    (snap) => {
      if (!snap.metadata.fromCache) onChange(offIn(snap.data()))
    },
    onError,
  )
}

/**
 * What is off for one signed-in person. An administrator is exempt, so their
 * list is always empty; that is looked up only while something is off.
 */
export function watchOwnLimits(
  db: Firestore,
  person: { uid: string; domain: string },
  onChange: (off: MemberFeature[]) => void,
) {
  let stopMember: (() => void) | undefined
  let off: MemberFeature[] = []
  // Until the membership is known, wait rather than show a limit too early.
  let exempt = true
  const stopRules = watchMemberRules(
    db,
    person.domain,
    (next) => {
      off = next
      if (off.length === 0) {
        stopMember?.()
        stopMember = undefined
        onChange([])
      } else if (stopMember) onChange(exempt ? [] : off)
      else
        stopMember = onSnapshot(
          doc(db, 'enterprise_orgs', person.domain, 'members', person.uid),
          (snap) => {
            if (snap.metadata.fromCache) return
            const member = snap.data()
            exempt = member?.active === true && member.role === 'admin'
            onChange(exempt ? [] : off)
          },
          () => onChange(off),
        )
    },
    () => {},
  )
  return () => {
    stopRules()
    stopMember?.()
  }
}

/**
 * Older library items hold their file, which anyone who can see the list can
 * read. Moves each file to its own document, which the download switch covers.
 * New items never hold one, so once this has run there is nothing left to move.
 */
export async function separateLibraryFiles(db: Firestore, domain: string) {
  const items = collection(db, 'enterprise_orgs', domain, 'items')
  let last: QueryDocumentSnapshot | undefined
  do {
    const page = await getDocsFromServer(
      query(items, limit(50), ...(last ? [startAfter(last)] : [])),
    )
    for (const { id, ref } of page.docs.filter((item) => item.get('file')))
      // Read again inside, so an edit made meanwhile is never lost.
      await runTransaction(db, async (tx) => {
        const file = (await tx.get(ref)).get('file')
        if (!file) return
        tx.set(doc(db, 'enterprise_orgs', domain, 'files', id), { file })
        tx.update(ref, { file: deleteField() })
      })
    last = page.docs.length === 50 ? page.docs.at(-1) : undefined
  } while (last)
}

/** Flips one switch and writes its line in the change record together. */
export async function setMemberRule(
  db: Firestore,
  domain: string,
  by: { uid: string; email: string },
  rule: MemberFeature,
  allowed: boolean,
) {
  if (rule === 'library_download' && !allowed)
    await separateLibraryFiles(db, domain)
  await runTransaction(db, async (tx) => {
    const off = offIn((await tx.get(rulesRef(db, domain))).data())
    // A colleague already made the same choice.
    if (off.includes(rule) !== allowed) return
    const change = doc(
      collection(db, 'enterprise_orgs', domain, 'rule_changes'),
    )
    tx.set(change, {
      rule,
      allowed,
      by: by.uid,
      email: by.email,
      at: serverTimestamp(),
    })
    tx.set(rulesRef(db, domain), {
      off: allowed ? off.filter((id) => id !== rule) : [...off, rule],
      change: change.id,
      updated_at: serverTimestamp(),
    })
  })
}

export interface RuleChange {
  id: string
  rule: string
  allowed: boolean
  email: string
  at: Date | null
}

/** The newest 50 changes. */
export async function listRuleChanges(
  db: Firestore,
  domain: string,
): Promise<RuleChange[]> {
  const found = await getDocsFromServer(
    query(
      collection(db, 'enterprise_orgs', domain, 'rule_changes'),
      orderBy('at', 'desc'),
      limit(50),
    ),
  )
  return found.docs.map((snap) => ({
    id: snap.id,
    rule: snap.get('rule') as string,
    allowed: snap.get('allowed') as boolean,
    email: snap.get('email') as string,
    at: snap.get('at')?.toDate?.() ?? null,
  }))
}

const KINDS = ['agents', 'skills', 'councils'] as const
export interface PublicItem {
  source: (typeof KINDS)[number]
  id: string
  name: string
}

/** Everything one member has live on the public site. */
export async function listPublicItems(
  db: Firestore,
  owner: string,
): Promise<PublicItem[]> {
  const lists = await Promise.all(
    KINDS.map(async (source) => {
      const items: PublicItem[] = []
      let cursor: QueryDocumentSnapshot | undefined
      do {
        const page = await getDocsFromServer(
          query(
            collection(db, source),
            where('owner_uid', '==', owner),
            where('visibility', '==', 'public'),
            where('review_status', '==', 'approved'),
            limit(20),
            ...(cursor ? [startAfter(cursor)] : []),
          ),
        )
        for (const snap of page.docs)
          items.push({
            source,
            id: snap.id,
            name: String(snap.get('title') || snap.get('name') || snap.id),
          })
        cursor = page.docs.length === 20 ? page.docs.at(-1) : undefined
      } while (cursor)
      return items
    }),
  )
  return lists.flat()
}

/**
 * Makes a member's public item private, drops an edit waiting for review, and
 * tells the exporter, so it leaves the public site with the next build. The
 * member keeps the item.
 */
export async function takeDown(db: Firestore, { source, id }: PublicItem) {
  await runTransaction(db, async (tx) => {
    const item = doc(db, source, id)
    const live = await tx.get(item)
    if (live.get('visibility') !== 'public') return
    tx.update(item, { visibility: 'private', review_status: 'pending' })
    tx.delete(doc(db, `${source.slice(0, -1)}_edits`, id))
    if (source === 'councils')
      tx.set(doc(db, 'export_sources', source, 'changes', id), {
        revision: crypto.randomUUID(),
        changed_at: serverTimestamp(),
      })
    else markExportChange(tx, db, source, id)
  })
}
