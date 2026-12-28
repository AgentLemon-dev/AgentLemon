// The official AgentLemon account (README section 4, proposed 2026-12-27).
//
// One setting names it: the document official_account/current, {uid}. Empty or
// missing means there is no official account, and the export, the safety
// review and the deletion job behave exactly as before. Filled, the 97 starter
// items (44 agents, 42 skills, 11 councils) are read from Firestore like any
// other item and belong to that account.
import type { Firestore } from 'firebase-admin/firestore'
import { isReservedId, type AddressKind } from '../src/lib/reservedIds'
import type { AgentAuthor } from '../src/types/agent'

/** Who owned the starter items before the move (a name, not a real account). */
export const SEED_OWNER = 'agentforge'
export const OFFICIAL_HANDLE = 'agentlemon'
export const OFFICIAL_NAME = 'AgentLemon'
/** The username the account uses until the move. */
export const INTERIM_HANDLE = 'agentlemonhq'

export interface OfficialRule {
  uid: string
}

export const SETTING_PATH = 'official_account/current'
export const PRIVATE_PATH = 'official_account/private'

/** Reads the setting. Empty, missing or malformed all mean "no official account". */
export async function readOfficial(
  db: Firestore,
): Promise<OfficialRule | null> {
  const uid = (await db.doc(SETTING_PATH).get()).get('uid')
  return typeof uid === 'string' && uid.length > 0 && !uid.includes('/')
    ? { uid }
    : null
}

export function officialAuthor(uid: string): AgentAuthor {
  return {
    uid,
    name: OFFICIAL_NAME,
    handle: OFFICIAL_HANDLE,
    verified: true,
  }
}

/**
 * An item on a sample's address that is neither the official account's nor
 * still in the seed owner's hands. With the setting empty the built-in samples
 * already win, so this is only asked in filled mode, where nothing else keeps a
 * stranger out of the export. The seed owner passes so that the move and the
 * undo can hand records over in either order without a gap in the catalog (only
 * Admin access can write a record owned by the seed owner; the rules refuse
 * every person).
 */
export function isSquatter(
  kind: AddressKind,
  id: string,
  ownerUid: string | undefined,
  official: OfficialRule | null | undefined,
): boolean {
  return (
    !!official &&
    isReservedId(kind, id) &&
    ownerUid !== official.uid &&
    ownerUid !== SEED_OWNER
  )
}
