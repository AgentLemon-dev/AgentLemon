/**
 * What the signed-in person's company has switched off for them. The lazy
 * CompanyLimits component fills it; everything else only reads it, so this file
 * stays free of Firebase and may be in the startup bundle. It decides what is
 * shown. `firestore.rules` decides what is allowed.
 */
import { useSyncExternalStore } from 'react'
import { isMemberFeature, type MemberFeature } from './memberRules'

const KEY = 'agentlemon:company-off'
const NONE: readonly MemberFeature[] = []
const listeners = new Set<() => void>()
// Remembered between visits, so a blocked page does not flash while loading.
let current = remembered()

function remembered(): { uid: string; off: readonly MemberFeature[] } {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (typeof saved?.uid === 'string' && Array.isArray(saved.off))
      return { uid: saved.uid, off: saved.off.filter(isMemberFeature) }
  } catch {
    // Storage blocked or damaged: wait for the real answer.
  }
  return { uid: '', off: NONE }
}

export function setCompanyLimits(uid: string, off: readonly MemberFeature[]) {
  current = { uid, off: off.length ? off : NONE }
  try {
    if (off.length) localStorage.setItem(KEY, JSON.stringify(current))
    else localStorage.removeItem(KEY)
  } catch {
    // Storage blocked: only the first moment of the next visit differs.
  }
  listeners.forEach((listener) => listener())
}

/** Keeps the remembered answer only for the person it belongs to. */
export function keepCompanyLimitsFor(uid: string | null) {
  if (current.off.length && current.uid !== uid) setCompanyLimits('', NONE)
}

export const companyLimits = () => current.off

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useCompanyLimits = () =>
  useSyncExternalStore(subscribe, companyLimits, () => NONE)

export const useCompanyOff = (feature: MemberFeature) =>
  useCompanyLimits().includes(feature)
