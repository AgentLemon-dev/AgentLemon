// Read only. Says whose the old published versions are that sit on starter
// addresses and belong to another account, and what still points at them, so a
// person can decide what to do with them. Writes nothing.
//
// The logs are public: accounts are "account A", "account B". A username is
// printed only for an admin (a maintainer); nothing else identifies anyone.
import type { Firestore } from 'firebase-admin/firestore'
import { itemHash } from './verificationGate'
import type { Kind, Seeds } from './officialAccountMove'
import type { ReviewRecord } from './aiReview'

export interface Foreign {
  kind: Kind
  id: string
  version: string
  owner: string
  data: Record<string, unknown>
}

const PLACES = [
  ['saved copies, stacks and other private lists', 'private', true],
  ['Liked lists', 'liked'],
  ['old Bookmarks', 'profile_saves'],
  ['public stacks', 'profile_stacks'],
  ['councils', 'councils'],
  ['old council versions', 'council_versions'],
  ['council edits waiting', 'council_edits'],
] as const

/** Does anything inside `value` name this exact version? */
function namesVersion(value: unknown, id: string, version: string): boolean {
  if (typeof value === 'string')
    return new RegExp(`(^|:)${id}@${version.replaceAll('.', '\\.')}$`).test(
      value,
    )
  if (!value || typeof value !== 'object') return false
  const values = Object.values(value)
  return (
    (values.some((v) => typeof v === 'string' && named(v, id)) &&
      values.includes(version)) ||
    values.some((v) => namesVersion(v, id, version))
  )
}
/** `id`, `kind:id` or `id@version`. */
const named = (text: string, id: string) =>
  new RegExp(`(^|:)${id}(@|$)`).test(text)
/** Does anything inside `value`, keys included, name this address? */
function namesAddress(value: unknown, id: string): boolean {
  if (typeof value === 'string') return named(value, id)
  if (!value || typeof value !== 'object') return false
  return Object.entries(value).some(
    ([key, v]) => named(key, id) || namesAddress(v, id),
  )
}

export async function reportForeign(
  db: Firestore,
  seeds: Seeds,
  foreign: readonly Foreign[],
): Promise<string[]> {
  if (!foreign.length) return []
  const places = await Promise.all(
    PLACES.map(async ([label, name, group]) => ({
      label,
      docs: (
        await (group
          ? db.collectionGroup(name).get()
          : db.collection(name).get())
      ).docs.map((doc) => ({
        // users/<uid>/private/<doc> and <list>/<uid> are named by the owner.
        owner:
          (doc.get('owner_uid') as string | undefined) ??
          (group ? doc.ref.parent.parent?.id : doc.id),
        data: doc.data(),
      })),
    })),
  )
  const owners = [...new Set(foreign.map((f) => f.owner))]
  const lines: string[] = []
  for (const [i, owner] of owners.entries()) {
    const admin = (await db.doc(`admins/${owner}`).get()).exists
    const profile = await db.doc(`users/${owner}`).get()
    lines.push(
      `account ${String.fromCharCode(65 + i)}: ${
        admin
          ? `an admin, username ${String(profile.get('handle'))}`
          : profile.exists
            ? 'not an admin'
            : 'has no profile any more'
      }`,
    )
  }
  for (const f of foreign) {
    const list =
      f.kind === 'agent'
        ? seeds.agents
        : f.kind === 'skill'
          ? seeds.skills
          : seeds.councils
    const seed = list.find((s) => s.id === f.id) as ReviewRecord
    const same =
      itemHash(f.kind, f.data as unknown as ReviewRecord) ===
      itemHash(f.kind, seed)
    const version = places
      .map(({ label, docs }) => {
        const hits = docs.filter((d) => namesVersion(d.data, f.id, f.version))
        const mine = hits.filter((d) => d.owner === f.owner).length
        return hits.length
          ? `${label} ${hits.length} (${mine} of that account)`
          : ''
      })
      .filter(Boolean)
    const address = places
      .map(({ label, docs }) => {
        const n = docs.filter((d) => namesAddress(d.data, f.id)).length
        return n ? `${label} ${n}` : ''
      })
      .filter(Boolean)
    lines.push(
      `${f.kind} ${f.id}@${f.version}: account ${String.fromCharCode(65 + owners.indexOf(f.owner))}, ` +
        `${same ? 'same text as' : 'different text from'} the starter. ` +
        `Points at this version: ${version.join(', ') || 'nothing'}. ` +
        `Names the address (any version): ${address.join(', ') || 'nothing'}.`,
    )
  }
  return lines
}
