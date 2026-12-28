import { useEffect } from 'react'
import { useAuth } from '@/auth/AuthProvider'

/**
 * Loads the signed-in visitor's block list so every page can hide the people
 * they blocked. Signed-out visitors never load it, and Firebase code is not in
 * the startup bundle: the sync is imported only once someone is signed in.
 */
export function BlocksSync() {
  const { status, user } = useAuth()
  const uid = status === 'signed-in' && user ? user.uid : null
  useEffect(() => {
    if (!uid) return
    let stop: (() => void) | undefined
    let cancelled = false
    import('@/services/blockSync')
      .then((sync) => {
        if (cancelled) return
        stop = sync.startBlockSync(uid)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      stop?.()
    }
  }, [uid])
  return null
}
