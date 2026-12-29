import { useEffect, useState } from 'react'

/**
 * The official account's id; null when none is set; undefined while it is
 * still being read, so an editor can wait instead of guessing (a wrong guess
 * would treat the official owner's sample address as taken). The service
 * loads on demand so pages that never edit an item do not pull in Firestore.
 */
export function useOfficialUid(signedIn: boolean): string | null | undefined {
  const [uid, setUid] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (!signedIn) {
      setUid(null)
      return
    }
    let active = true
    void import('@/services/officialAccount').then((m) =>
      m.getOfficialUid().then((value) => {
        if (active) setUid(value)
      }),
    )
    return () => {
      active = false
    }
  }, [signedIn])
  return uid
}
