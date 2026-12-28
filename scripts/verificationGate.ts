// Ties the Verified badge to the exact content that was checked, not to an id
// or a version number the author controls. A verdict stores the fingerprint of
// the text it read (`contentHash`). The catalog export compares it with the
// fingerprint of the text it is about to publish. A mismatch means the text
// changed after the check, so the item is Pending until it is read again.
import { contentHash, reviewText } from './aiReview'
import type { ReviewKind, ReviewRecord } from './aiReview'
import { skillVersionPath } from '../src/lib/skillSchema'
import { councilVersionPath } from '../src/lib/councilSchema'
import type { PublicExport } from './export-catalog'

export interface GateInput {
  /** Keys the verdict list calls Verified, such as `skill_pdf-forms`. */
  verified: readonly string[]
  /** Fingerprints stored with those verdicts. */
  hashes: Readonly<Record<string, string>>
  /** Fingerprint of the text the export publishes now, for every public item. */
  current: ReadonlyMap<string, string>
  /** The maintainers' own items: reviewed as code, always Verified. */
  seedKeys: readonly string[]
}
export interface GateResult {
  /** Verified and proven to match the published text. */
  verified: string[]
  /** What the verdict covers, written to `verification.json` as `h`. */
  hashes: Record<string, string>
  /** Verified in the list, but the published text is not what was checked. */
  stale: string[]
  /** Verified with no stored fingerprint (older verdicts). Kept, and counted. */
  legacy: string[]
}

export function itemHash(kind: ReviewKind, record: ReviewRecord): string {
  return contentHash(reviewText(kind, record))
}

export function gateVerification(input: GateInput): GateResult {
  const out: GateResult = { verified: [], hashes: {}, stale: [], legacy: [] }
  const seeds = new Set(input.seedKeys)
  for (const key of new Set([...input.seedKeys, ...input.verified])) {
    const now = input.current.get(key)
    if (seeds.has(key)) {
      out.verified.push(key)
      if (now) out.hashes[key] = now
      continue
    }
    const checked = input.hashes[key]
    if (!checked && now) {
      out.verified.push(key)
      out.legacy.push(key)
      continue
    }
    // Not in this export (private, friends-only, hidden or gone): there is no
    // published text for a badge to describe, so it is left out. The stored
    // verdict stays and counts again if the same text is published again.
    if (!now) continue
    if (now !== checked) {
      out.stale.push(key)
      continue
    }
    out.verified.push(key)
    out.hashes[key] = checked
  }
  out.verified.sort()
  out.stale.sort()
  return out
}

/** Fingerprint of every public item's text exactly as this export publishes it. */
export function currentHashes(
  output: Pick<
    PublicExport,
    'catalog' | 'skillIndex' | 'skillFiles' | 'councilIndex' | 'councilFiles'
  >,
): Map<string, string> {
  const out = new Map<string, string>()
  for (const agent of output.catalog)
    out.set(`agent_${agent.id}`, itemHash('agent', agent))
  for (const entry of output.skillIndex.skills) {
    const full = output.skillFiles.get(
      skillVersionPath(entry.id, entry.version),
    )
    if (full) out.set(`skill_${entry.id}`, itemHash('skill', full))
  }
  for (const entry of output.councilIndex.councils) {
    const full = output.councilFiles.get(
      councilVersionPath(entry.id, entry.version),
    )
    if (full) out.set(`council_${entry.id}`, itemHash('council', full))
  }
  return out
}
