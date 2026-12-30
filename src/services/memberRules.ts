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

const featuresIn = (value: unknown): MemberFeature[] =>
  Array.isArray(value) ? value.filter(isMemberFeature) : []

/** What one member may do differently from everyone else. */
export interface PersonRules {
  on: MemberFeature[]
  off: MemberFeature[]
}
const personIn = (
  data: { on?: unknown; off?: unknown } | undefined,
): PersonRules => ({ on: featuresIn(data?.on), off: featuresIn(data?.off) })

/** What is off for someone: the company's list with their exceptions. */
export const offForPerson = (company: MemberFeature[], person: PersonRules) => [
  ...new Set([
    ...company.filter((rule) => !person.on.includes(rule)),
    ...person.off,
  ]),
]

const memberRef = (db: Firestore, domain: string, uid: string) =>
  doc(db, 'enterprise_orgs', domain, 'members', uid)

// Without this, a document that is already cached never arrives as confirmed.
const fresh = { includeMetadataChanges: true }

/** Calls back with what is off, now and after each change. */
export function watchMemberRules(
  db: Firestore,
  domain: string,
  onChange: (off: MemberFeature[], set: boolean) => void,
  onError: () => void,
) {
  return onSnapshot(
    rulesRef(db, domain),
    fresh,
    (snap) => {
      if (!snap.metadata.fromCache)
        onChange(featuresIn(snap.get('off')), snap.exists())
    },
    onError,
  )
}

/** Calls back with one member's exceptions, now and after each change. */
export function watchPersonRules(
  db: Firestore,
  domain: string,
  uid: string,
  onChange: (person: PersonRules) => void,
  onError: () => void,
) {
  return onSnapshot(
    memberRef(db, domain, uid),
    fresh,
    (snap) => {
      if (!snap.metadata.fromCache) onChange(personIn(snap.data()))
    },
    onError,
  )
}

/**
 * What is off for one signed-in person. An administrator is exempt, so their
 * list is always empty. The membership is looked up only once the company has
 * changed a rule.
 */
export function watchOwnLimits(
  db: Firestore,
  person: { uid: string; domain: string },
  onChange: (off: MemberFeature[]) => void,
) {
  let stopMember: (() => void) | undefined
  let company: MemberFeature[] = []
  // Until the membership is known, say nothing: what the page remembers stands.
  let limits: ((company: MemberFeature[]) => MemberFeature[]) | undefined
  const tell = () => limits && onChange(limits(company))
  const stopRules = watchMemberRules(
    db,
    person.domain,
    (off, set) => {
      company = off
      if (!set) onChange([])
      if (set && !stopMember)
        stopMember = onSnapshot(
          memberRef(db, person.domain, person.uid),
          fresh,
          (snap) => {
            if (snap.metadata.fromCache) return
            const member = snap.data()
            const active = member?.active === true
            const own = personIn(member)
            limits =
              active && member?.role === 'admin'
                ? () => []
                : (all) => offForPerson(all, active ? own : { ...own, on: [] })
            tell()
          },
          () => {
            limits = (all) => all
            tell()
          },
        )
      tell()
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

/**
 * Flips one switch, for everyone or for one member, and writes its line in the
 * change record together.
 */
export async function setMemberRule(
  db: Firestore,
  domain: string,
  by: { uid: string; email: string },
  rule: MemberFeature,
  allowed: boolean,
  person?: string,
) {
  if (rule === 'library_download' && !allowed)
    await separateLibraryFiles(db, domain)
  await runTransaction(db, async (tx) => {
    const off = featuresIn((await tx.get(rulesRef(db, domain))).get('off'))
    const own = person
      ? personIn((await tx.get(memberRef(db, domain, person))).data())
      : { on: [], off: [] }
    // A colleague already made the same choice.
    if (offForPerson(off, own).includes(rule) !== allowed) return
    const change = doc(
      collection(db, 'enterprise_orgs', domain, 'rule_changes'),
    )
    tx.set(change, {
      rule,
      allowed,
      by: by.uid,
      email: by.email,
      at: serverTimestamp(),
      ...(person && { person }),
    })
    if (person) {
      const others = (list: MemberFeature[]) => list.filter((id) => id !== rule)
      // Only a difference from everyone is kept.
      const differs = off.includes(rule) === allowed
      tx.update(memberRef(db, domain, person), {
        on: [...others(own.on), ...(differs && allowed ? [rule] : [])],
        off: [...others(own.off), ...(differs && !allowed ? [rule] : [])],
        change: change.id,
      })
    }
    tx.set(rulesRef(db, domain), {
      off: person
        ? off
        : allowed
          ? off.filter((id) => id !== rule)
          : [...off, rule],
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
  /** The member it was for. Missing when it was for everyone. */
  person?: string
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
    person: snap.get('person') as string | undefined,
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
