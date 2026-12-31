/**
 * Turns live council records into Councils page entries, with the checks the
 * export applies before it lists one. Pure, so tests run it outside a browser.
 */
import { lintCouncil } from '../services/councilSafety'
import type { CouncilIndexEntry } from '../types/council'
import type { ItemKind } from '../types/skill'
import { councilManifestSchema, validateCouncilRecord } from './councilSchema'
import { compareVersions } from './semver'
import { utf8ByteLength } from './skillSchema'

/** What the public files hold for one member. */
export interface PublicMember {
  kind: ItemKind
  id: string
  version: string
  author: { uid: string }
}

export function liveCouncilEntries(
  docs: readonly { id: string; data: unknown }[],
  members: readonly PublicMember[],
): CouncilIndexEntry[] {
  const published = new Map(members.map((m) => [`${m.kind}:${m.id}`, m]))
  return docs.flatMap(({ id, data }) => {
    const parsed = validateCouncilRecord(data)
    if (!parsed.ok) return []
    const { owner_uid, review_status, ...record } = parsed.value
    if (
      review_status !== 'approved' ||
      record.visibility !== 'public' ||
      record.author.uid !== owner_uid ||
      record.id !== id
    )
      return []
    const manifest = councilManifestSchema.strip().parse(record)
    // A newer version of a member has no public file until the next rebuild,
    // so the council page could not open it.
    const available = manifest.members.every(({ ref }) => {
      const held = published.get(`${ref.kind}:${ref.id}`)
      return !!held && compareVersions(ref.version, held.version) <= 0
    })
    if (
      !available ||
      lintCouncil(manifest).findings.some((f) => f.severity === 'block')
    )
      return []
    const { instructions, ...entry } = manifest
    return [
      {
        ...entry,
        instructions_bytes: utf8ByteLength(instructions),
        member_count: manifest.members.length,
      },
    ]
  })
}

/** Ids whose text the built site does not have yet. Counts are ignored. */
export function newerCouncils(
  live: readonly CouncilIndexEntry[],
  listed: readonly CouncilIndexEntry[],
): string[] {
  const text = (c: CouncilIndexEntry) =>
    JSON.stringify([
      c.version,
      c.name,
      c.description,
      c.tags,
      c.instructions_bytes,
      c.members,
    ])
  const held = new Map(listed.map((c) => [c.id, text(c)]))
  return live.filter((c) => held.get(c.id) !== text(c)).map((c) => c.id)
}
