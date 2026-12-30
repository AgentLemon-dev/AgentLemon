/**
 * "Replace mine" for a council (README section 4, 2026-12-29). Everything is
 * read before anything is written, a deleted member copy is made again, and a
 * failure partway leaves a council that still loads and can be retried.
 */
import {
  copyKey,
  splitKey,
  type CopyKey,
  type CopyUpdate,
  type SavedCopiesDoc,
} from './savedCopies'
import type { ItemRef } from '../types/skill'

type MemberKind = ItemRef['kind']

export interface NewMember<M> {
  kind: MemberKind
  /** The public member's id. */
  id: string
  manifest: M
}

export interface ReplaceCouncilOps<M> {
  /** The version of my copy, or null when I deleted it. */
  versionOf(kind: MemberKind, id: string): Promise<string | null>
  newId(sourceId: string): string
  /** Link a member about to be made, so it can never exist unrecorded. */
  remember(key: CopyKey, member: NewMember<M>): Promise<void>
  forget(key: CopyKey): Promise<void>
  create(kind: MemberKind, id: string, manifest: M): Promise<string>
  /** Returns the version that is live afterwards. */
  overwrite(
    kind: MemberKind,
    id: string,
    manifest: M,
  ): Promise<{ version: string; staged: boolean }>
  /** Point my council at these members and give it the new text. */
  updateCouncil(members: ItemRef[]): Promise<{ staged: boolean }>
  /** Point my council, otherwise unchanged, at its members' current versions. */
  repairCouncil(): Promise<void>
  /** Write the record: every member kept, and those the author dropped. */
  finish(
    members: { key: CopyKey; member: NewMember<M> }[],
    dropped: ReadonlyMap<CopyKey, string | undefined>,
  ): Promise<void>
}

export async function runReplaceCouncil<M>(
  update: CopyUpdate,
  doc: SavedCopiesDoc,
  members: readonly NewMember<M>[],
  ops: ReplaceCouncilOps<M>,
): Promise<{ staged: boolean }> {
  const mine = new Map<CopyKey, CopyKey>()
  for (const [key, entry] of Object.entries(doc.copies))
    if (entry.council === update.key) mine.set(entry.source, key as CopyKey)

  const plan = await Promise.all(
    members.map(async (member) => {
      const known = mine.get(copyKey(member.kind, member.id))
      const exists =
        known && (await ops.versionOf(member.kind, splitKey(known).id)) !== null
      return { member, id: exists ? splitKey(known).id : null }
    }),
  )

  const refs: ItemRef[] = []
  const kept: { key: CopyKey; member: NewMember<M> }[] = []
  let staged = false
  try {
    for (const { member, id: existing } of plan) {
      const { kind, manifest } = member
      const id = existing ?? ops.newId(member.id)
      const key = copyKey(kind, id)
      let version: string
      if (existing) {
        const result = await ops.overwrite(kind, id, manifest)
        version = result.version
        staged ||= result.staged
      } else {
        await ops.remember(key, member)
        try {
          version = await ops.create(kind, id, manifest)
        } catch (error) {
          await ops.forget(key).catch(() => {})
          throw error
        }
      }
      refs.push({ kind, id, version })
      kept.push({ key, member })
    }
    staged = (await ops.updateCouncil(refs)).staged || staged
  } catch (error) {
    // Members already overwritten have new versions; the council must pin them.
    await ops.repairCouncil().catch(() => {})
    throw error
  }

  const sources = new Set(
    members.map((member) => copyKey(member.kind, member.id)),
  )
  const dropped = new Map<CopyKey, string | undefined>()
  for (const [source, key] of mine)
    if (!sources.has(source))
      dropped.set(key, update.parts.find((part) => part.key === key)?.to)
  await ops.finish(kept, dropped)
  return { staged }
}
