import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import {
  countOrNull,
  commentsFromDocs,
  LIVE_COMMENTS_SHOWN,
} from '@/lib/liveRatings'
import type { ItemKind, RatingComment } from '@/lib/blockedWords'

export interface LiveRatings {
  thumbs_up: number | null
  /** Null for agents: only the hourly export counts their down votes. */
  thumbs_down: number | null
  comments: RatingComment[] | null
  /** True when the live read returned its full limit, so older ones exist. */
  moreComments: boolean
}

const NONE: LiveRatings = {
  thumbs_up: null,
  thumbs_down: null,
  comments: null,
  moreComments: false,
}

function useTabVisible(): boolean {
  const [visible, setVisible] = useState(
    () => typeof document === 'undefined' || !document.hidden,
  )
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}

/**
 * Live vote counts and comments for one public item, so a like or comment
 * from another person shows up in seconds instead of at the next hourly
 * export. The static files stay the first paint; this starts after the page
 * is on screen (the Firestore code is a separate download) and any failure
 * leaves the static numbers in place.
 */
export function useLiveRatings(
  kind: ItemKind,
  itemId: string,
  enabled: boolean,
): LiveRatings {
  const { status } = useAuth()
  // Signed-in people only: a signed-out visitor never loads Firestore.
  const signedIn = enabled && status === 'signed-in'
  // A hidden tab stops listening and picks up again when it is shown.
  const visible = useTabVisible()
  const allowed = signedIn && visible
  const [live, setLive] = useState<LiveRatings>(NONE)

  useEffect(() => setLive(NONE), [kind, itemId])

  useEffect(() => {
    if (!allowed) return
    let stop = () => {}
    let cancelled = false
    const timer = window.setTimeout(() => {
      Promise.all([import('@/lib/firebase'), import('firebase/firestore')])
        .then(
          ([
            { getFirebaseServices },
            { doc, collection, query, orderBy, limit, onSnapshot },
          ]) => {
            if (cancelled) return
            const { db } = getFirebaseServices()
            const col = kind === 'agent' ? 'agents' : 'skills'
            const stopItem = onSnapshot(
              doc(db, col, itemId),
              (snap) => {
                if (!snap.exists()) return
                const stats = (snap.get('stats') ?? {}) as Record<
                  string,
                  unknown
                >
                const up = countOrNull(
                  kind === 'agent' ? stats.stars : stats.thumbs_up,
                )
                const down =
                  kind === 'agent' ? null : countOrNull(stats.thumbs_down)
                setLive((prev) => ({
                  ...prev,
                  thumbs_up: up,
                  thumbs_down: kind === 'agent' ? null : (down ?? 0),
                }))
              },
              () => {},
            )
            const stopComments = onSnapshot(
              query(
                collection(db, col, itemId, 'comments'),
                orderBy('created_at', 'desc'),
                limit(LIVE_COMMENTS_SHOWN),
              ),
              (snap) => {
                const comments = commentsFromDocs(
                  snap.docs.map((d) => {
                    const data = d.data({ serverTimestamps: 'estimate' })
                    const at = data.created_at as
                      { toDate?: () => Date } | undefined
                    return {
                      id: d.id,
                      data: {
                        ...data,
                        created_at: at?.toDate
                          ? at.toDate().toISOString()
                          : undefined,
                      },
                    }
                  }),
                )
                setLive((prev) => ({
                  ...prev,
                  comments,
                  moreComments: snap.size >= LIVE_COMMENTS_SHOWN,
                }))
              },
              () => {},
            )
            stop = () => {
              stopItem()
              stopComments()
            }
          },
        )
        .catch(() => {})
    }, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      stop()
    }
  }, [kind, itemId, allowed])

  return live
}
