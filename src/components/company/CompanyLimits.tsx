import { useEffect } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { keepCompanyLimitsFor, setCompanyLimits } from '@/lib/companyLimits'
import { isPersonalEmailDomain } from '@/lib/enterpriseVerification'

/**
 * Follows the member rules of a signed-in person's company, so a switch works
 * on pages that are already open. Its own chunk, and nothing is read for
 * signed-out visitors or personal email addresses.
 */
export default function CompanyLimits() {
  const { status, user } = useAuth()
  const uid = user?.uid
  const domain = user?.emailVerified
    ? user.email.split('@').at(-1)?.toLowerCase()
    : undefined
  useEffect(() => {
    if (status === 'restoring') return
    keepCompanyLimitsFor(uid ?? null)
    if (!uid || !domain || isPersonalEmailDomain(domain)) return
    let active = true
    let stop: (() => void) | undefined
    Promise.all([import('@/lib/firebase'), import('@/services/memberRules')])
      .then(([{ getFirebaseServices }, { watchOwnLimits }]) => {
        if (!active) return
        stop = watchOwnLimits(
          getFirebaseServices().db,
          { uid, domain },
          (off) => active && setCompanyLimits(uid, off),
        )
      })
      .catch(() => {})
    return () => {
      active = false
      stop?.()
    }
  }, [status, uid, domain])
  return null
}
