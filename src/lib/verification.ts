import { useEffect, useState } from 'react'

export type ItemKind = 'agent' | 'skill' | 'council'
export type Verification = 'verified' | 'unverified' | 'pending'

interface VerificationFile {
  /** Keys (`skill_pdf-forms`) that passed review. */
  v: string[]
  /** Keys that were reviewed and did not clear it. */
  u: string[]
}

let loaded: Promise<VerificationFile | null> | undefined
let loadedAt = 0
/** A tab left open must not keep an old review file for hours. */
export const VERIFICATION_MAX_AGE_MS = 60_000

/** One small static file, built with the catalog. No database reads. */
export function loadVerification(now: number = Date.now(), fresh = false) {
  if (fresh || (loaded && now - loadedAt > VERIFICATION_MAX_AGE_MS))
    loaded = undefined
  if (!loaded) loadedAt = now
  loaded ??= fetch('/verification.json', { cache: 'no-cache' })
    .then((response) => (response.ok ? response.json() : null))
    .then((data: unknown) => {
      const file = data as Partial<VerificationFile> | null
      return Array.isArray(file?.v) && Array.isArray(file?.u)
        ? (file as VerificationFile)
        : null
    })
    .catch(() => null)
  return loaded
}

// Items the live layer shows whose text is newer than the review file. Until
// the next rebuild they must not carry an older Verified badge.
const unchecked = new Set<string>()
const listeners = new Set<() => void>()

/** Shows these items as Pending verification until the next rebuild. */
export function markPending(kind: ItemKind, ids: readonly string[]): void {
  let changed = false
  for (const id of ids) {
    const key = `${kind}_${id}`
    if (!unchecked.has(key)) {
      unchecked.add(key)
      changed = true
    }
  }
  if (changed) listeners.forEach((notify) => notify())
}

/**
 * Absent from the file means the review has not finished: Pending verification.
 * If the file cannot be read there is nothing honest to show, so no badge.
 */
export function verificationOf(
  file: VerificationFile | null,
  kind: ItemKind,
  id: string,
): Verification | null {
  if (!file) return null
  const key = `${kind}_${id}`
  if (unchecked.has(key)) return 'pending'
  if (file.v.includes(key)) return 'verified'
  if (file.u.includes(key)) return 'unverified'
  return 'pending'
}

export function useVerification(kind: ItemKind, id: string) {
  const [state, setState] = useState<Verification | null>(null)
  useEffect(() => {
    let active = true
    const refresh = () =>
      loadVerification().then((file) => {
        if (active) setState(verificationOf(file, kind, id))
      })
    refresh()
    listeners.add(refresh)
    // Coming back to a tab that stayed open across a rebuild: read the review
    // file again, so an edited item does not keep an old Verified badge.
    const visible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', visible)
    return () => {
      active = false
      listeners.delete(refresh)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [kind, id])
  return state
}

export const VERIFICATION_LABEL: Record<Verification, string> = {
  verified: 'Verified',
  unverified: 'Unverified',
  pending: 'Pending verification',
}

export const VERIFICATION_EXPLAINER: Record<Verification, string> = {
  pending:
    'This was published recently and has not been reviewed yet. AgentLemon reviews every public skill, agent and council, and that usually takes about an hour.',
  verified: 'AgentLemon reviewed this and found nothing that needed a change.',
  unverified:
    'AgentLemon has not cleared this. It may be fine, but we have not checked it to our standard, so take care before you use it. The author can fix it and ask for another review.',
}

export const VERIFICATION_DISCLAIMER =
  'Reviews can miss things. Anything you download or run is at your own risk, and AgentLemon is not liable for harm it causes.'
