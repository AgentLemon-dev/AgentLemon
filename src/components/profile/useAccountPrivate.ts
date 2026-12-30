import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'

/**
 * Whether the signed-in account is private, which takes Public off the table.
 * Null until read; the database rules refuse Public either way.
 */
export function useAccountPrivacy(): boolean | null {
  const { user } = useAuth()
  const uid = user?.uid ?? null
  const [value, setValue] = useState<{ uid: string; on: boolean } | null>(null)
  useEffect(() => {
    if (!uid) return
    let live = true
    import('@/services/follows')
      .then((api) => api.isAccountPrivate(uid))
      .then((on) => live && setValue({ uid, on }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [uid])
  return value && value.uid === uid ? value.on : null
}

export function useAccountPrivate(): boolean {
  return useAccountPrivacy() === true
}
