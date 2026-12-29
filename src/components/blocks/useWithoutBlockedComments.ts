import { useEffect, useMemo, useState } from 'react'
import type { ItemKind, RatingComment } from '@/lib/blockedWords'
import { isBlockedUser, useBlockedUsers } from '@/lib/blockedUsers'

const NONE: ReadonlySet<string> = new Set()

/**
 * An item's comments without those by blocked people. A person is matched by
 * their id, never by the name a comment was posted under, because names can
 * change hands. The hourly ratings files carry no author id, so for those the
 * comment records say which ids are a blocked person's. The username is only a
 * fallback until that read answers (or if it fails).
 */
export function useWithoutBlockedComments(
  kind: ItemKind,
  itemId: string,
  comments: RatingComment[],
  signedIn: boolean,
): RatingComment[] {
  const blocked = useBlockedUsers()
  const uids = [...blocked.uids].sort().join(',')
  const key = signedIn && uids ? `${kind}/${itemId}/${uids}` : ''
  const [found, setFound] = useState<{ key: string; ids: ReadonlySet<string> }>(
    { key: '', ids: NONE },
  )

  useEffect(() => {
    if (!key) return
    let active = true
    Promise.all([import('@/lib/firebase'), import('firebase/firestore')])
      .then(
        async ([
          { getFirebaseServices },
          { collection, getDocs, limit, query, where },
        ]) => {
          const { db } = getFirebaseServices()
          const col = collection(
            db,
            kind === 'agent' ? 'agents' : 'skills',
            itemId,
            'comments',
          )
          const all = uids.split(',')
          const ids = new Set<string>()
          // Thirty is the most an `in` filter takes, fifty the rules' page size.
          for (let at = 0; at < all.length; at += 30) {
            const page = await getDocs(
              query(
                col,
                where('author_uid', 'in', all.slice(at, at + 30)),
                limit(50),
              ),
            )
            for (const row of page.docs) ids.add(row.id)
          }
          if (active) setFound({ key, ids })
        },
      )
      .catch(() => {})
    return () => {
      active = false
    }
  }, [key, kind, itemId, uids])

  return useMemo(() => {
    if (blocked.uids.size === 0) return comments
    const checked = found.key === key
    return comments.filter((comment) => {
      if (comment.author_uid)
        return !isBlockedUser(blocked, { uid: comment.author_uid })
      if (found.ids.has(comment.id)) return false
      return (
        checked || !isBlockedUser(blocked, { handle: comment.author_handle })
      )
    })
  }, [blocked, comments, found, key])
}

/** The id of whoever wrote a comment, from its record. Null when unreadable. */
export async function commentAuthorUid(
  kind: ItemKind,
  itemId: string,
  commentId: string,
): Promise<string | null> {
  const [{ getFirebaseServices }, { doc, getDoc }] = await Promise.all([
    import('@/lib/firebase'),
    import('firebase/firestore'),
  ])
  const snap = await getDoc(
    doc(
      getFirebaseServices().db,
      kind === 'agent' ? 'agents' : 'skills',
      itemId,
      'comments',
      commentId,
    ),
  )
  const uid: unknown = snap.get('author_uid')
  return typeof uid === 'string' && uid ? uid : null
}
