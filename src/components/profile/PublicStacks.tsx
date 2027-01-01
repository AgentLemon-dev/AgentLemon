import { useEffect, useState } from 'react'
import type { FriendItem } from '@/services/friendKeys'
import { isCategoryShare, type PublicStack } from '@/lib/profileStacks'
import { CopyStackButton } from './CopyStackButton'
import { SavedItems } from './SavedItems'

/**
 * The Stacks tab of a profile: each public stack with the public items it
 * holds. Items resolve against the public catalog, so anything that stopped
 * being public drops out.
 */
export function PublicStacks({
  stacks,
  owner,
  ownerUid,
  canCopy,
  friendUid = null,
}: {
  stacks: readonly PublicStack[]
  owner: string
  ownerUid?: string
  /** False on your own profile: you already have these. */
  canCopy: boolean
  /** Set when the viewer is this person's friend. */
  friendUid?: string | null
}) {
  const [shared, setShared] = useState<FriendItem[]>()
  useEffect(() => {
    if (!friendUid) return
    let live = true
    import('@/services/friendKeys')
      .then((api) => api.loadFriendItems(friendUid))
      .then((items) => live && setShared(items))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [friendUid])
  return (
    <div className="space-y-8">
      {stacks
        .filter(({ id }) => isCategoryShare(id))
        .map((stack) => (
          <section
            key={stack.id}
            aria-labelledby={`pub-stack-${stack.id}`}
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id={`pub-stack-${stack.id}`}
                className="text-lg font-semibold text-fg [overflow-wrap:anywhere]"
              >
                {stack.name}
              </h2>
            </div>
            {canCopy && <CopyStackButton stack={stack} ownerUid={ownerUid} />}
            <SavedItems
              keys={stack.items}
              pending={stack.pending}
              shared={shared}
              emptyText={`${owner} has no items on this stack that you can open.`}
            />
          </section>
        ))}
    </div>
  )
}
