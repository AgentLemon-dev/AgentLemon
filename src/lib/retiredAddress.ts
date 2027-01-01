/**
 * Web addresses that are used up (README section 4, 2027-01-01). Deleting an
 * agent, skill or council retires its address for good, so a new item with the
 * same name can never pick up what was stored about the old one: saved copies,
 * Liked lists, shared stacks and removed-as-harmful locks.
 *
 * `retired_addresses/<hash>` is an empty record named by a hash of `kind:id`,
 * so the records cannot be listed or read back into addresses. The hash has no
 * secret: a signed-in person who knows an exact address can confirm it was
 * used. firestore.rules computes the same hash.
 */
export type RetiredKind = 'agent' | 'skill' | 'council'

export const RETIRED_COLLECTION = 'retired_addresses'

export async function retiredPath(kind: RetiredKind, id: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${kind}:${id}`),
  )
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  )
    .join('')
    // The rules' toHexString() gives capitals.
    .toUpperCase()
  return `${RETIRED_COLLECTION}/${hex}`
}
