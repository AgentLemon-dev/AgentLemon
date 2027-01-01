import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Notice } from '@/components/studio/parts'

/**
 * Tells a frozen person why the site stopped working. One read per page load,
 * only for someone signed in. It is a separate chunk, so the startup bundle
 * stays free of Firebase.
 */
export default function FrozenNotice() {
  const { user } = useAuth()
  const uid = user?.uid
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => {
    setNote(null)
    if (!uid) return
    let active = true
    import('@/services/freeze')
      .then(({ readOwnFreeze }) => readOwnFreeze(uid))
      .then((value) => active && setNote(value))
      .catch(() => {})
    return () => {
      active = false
    }
  }, [uid])
  if (note === null) return null
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-4 sm:px-6">
      <Notice tone="error" role="alert" title="This account is frozen">
        <p>
          AgentLemon froze this account after unusual activity. Following, chat
          and reporting are blocked now, and your sign-in is being turned off.
          Your items are untouched. To ask for a review, open Report content or
          a bug at the bottom of the page and choose Report a bug.
        </p>
        {note && <p>Note from the team: {note}</p>}
      </Notice>
    </div>
  )
}
