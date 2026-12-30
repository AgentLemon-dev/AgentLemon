import { useAccountPrivacy } from '@/components/profile/useAccountPrivate'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { agentRepository } from '@/lib/agentRepository'
import {
  buildPublicStack,
  PUBLIC_STACKS_MAX,
  sameStack,
  type PublicStack,
} from '@/lib/profileStacks'
import type { StackPinsDoc } from '@/lib/stackPins'
import { skillRepository } from '@/lib/skillRepository'
import { publicCouncils } from '@/services/councilPublic'
import type { StacksDoc } from '@/types/stack'

/** Keys (`skill:<id>`) of every public agent, skill and council. */
async function loadPublicKeys(): Promise<Set<string> | null> {
  const [agents, skills, councils] = await Promise.all([
    agentRepository.listAgents(),
    skillRepository.listSkills(),
    publicCouncils.list().catch(() => []),
  ])
  if (skills.state === 'error') return null
  const keys = new Set<string>()
  for (const a of agents) keys.add(`agent:${a.id}`)
  for (const s of skills.skills) keys.add(`skill:${s.id}`)
  for (const c of councils) keys.add(`council:${c.id}`)
  return keys
}

/**
 * Which of the user's stacks are public on their profile. A public stack is a
 * published snapshot of its public items; this keeps it current when the stack
 * changes (`keepCurrent`, used on the Stacks page) and turns one on or off.
 */
export function usePublicStacks(
  doc: StacksDoc | null,
  pins: StackPinsDoc | null,
  { keepCurrent = false }: { keepCurrent?: boolean } = {},
) {
  const { user } = useAuth()
  const uid = user?.uid ?? null
  const privacy = useAccountPrivacy()
  const isPrivate = privacy === true
  const [friendKeys, setFriendKeys] = useState<Set<string> | null>(null)
  const [published, setPublished] = useState<PublicStack[] | null>(null)
  const [publicKeys, setPublicKeys] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const writing = useRef(false)

  useEffect(() => {
    if (!uid) return
    let active = true
    void (async () => {
      try {
        const api = await import('@/services/profileStacks')
        const [mine, loaded] = await Promise.all([
          api.getProfileStacks(uid),
          loadPublicKeys(),
        ])
        if (!active) return
        setPublished(mine)
        setPublicKeys(loaded)
      } catch {
        // Sharing is an extra; the page works without it.
      }
    })()
    return () => {
      active = false
    }
  }, [uid])

  // A private account has no new public items, so its friends-only items may be
  // on a shared stack too.
  useEffect(() => {
    if (!uid || !isPrivate) return
    let active = true
    void import('@/services/friendKeys')
      .then((api) => api.loadFriendKeys(uid))
      .then((loaded) => active && setFriendKeys(loaded))
      .catch(() => {})
    return () => {
      active = false
    }
  }, [uid, isPrivate])
  /** Keys a shared stack may hold. Null until everything needed is loaded. */
  const keys = useMemo(() => {
    // Not knowing yet must not look like "public": it would unshare stacks.
    if (privacy === null) return null
    if (!publicKeys || !isPrivate) return publicKeys
    return friendKeys && new Set([...publicKeys, ...friendKeys])
  }, [publicKeys, friendKeys, privacy, isPrivate])

  const write = useCallback(
    async (next: PublicStack[]) => {
      const api = await import('@/services/profileStacks')
      await api.saveProfileStacks(next)
      // A name people have not seen yet is checked now, not at the next timer.
      if (
        next.some(
          (entry) =>
            !published?.some(
              (old) => old.id === entry.id && old.name === entry.name,
            ),
        )
      )
        void import('@/services/wakeJobs').then((jobs) =>
          jobs.wakeJobs({ kind: 'stack' }),
        )
      setPublished(next)
    },
    [published],
  )

  /** What the public copy of every published stack should say now. */
  const wanted = useMemo(() => {
    if (!doc || !published || !keys) return null
    // A public stack that now holds an item that is not public goes private.
    return published
      .filter(
        (entry) =>
          !Object.entries(doc.placements).some(
            ([key, p]) => p.stacks.includes(entry.id) && !keys.has(key),
          ),
      )
      .map((entry) => buildPublicStack(doc, entry.id, pins, keys))
      .filter((entry): entry is PublicStack => entry !== null)
  }, [doc, published, keys, pins])

  useEffect(() => {
    if (!keepCurrent || !wanted || !published || writing.current) return
    const same =
      wanted.length === published.length &&
      wanted.every((entry, index) => sameStack(entry, published[index]))
    if (same) return
    const dropped = published.filter(
      (entry) => !wanted.some((kept) => kept.id === entry.id),
    )
    if (dropped.length > 0)
      setNotice(
        `${dropped.map((entry) => entry.name).join(', ')} went back to private because it now holds an item that is not public.`,
      )
    writing.current = true
    void write(wanted)
      .catch(() => {})
      .finally(() => {
        writing.current = false
      })
  }, [keepCurrent, wanted, published, write])

  const isPublic = (id: string) =>
    (published ?? []).some((entry) => entry.id === id)

  async function setPublic(id: string, on: boolean) {
    if (!doc || !published || !keys) return
    setError('')
    setBusy(true)
    try {
      if (on) {
        if (published.length >= PUBLIC_STACKS_MAX)
          throw new Error('You can share at most 12 stacks.')
        const entry = buildPublicStack(doc, id, pins, keys)
        if (entry) await write([...published.filter((s) => s.id !== id), entry])
      } else await write(published.filter((entry) => entry.id !== id))
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not change that.',
      )
    } finally {
      setBusy(false)
    }
  }

  /** How many items a stack would show to visitors. */
  const shownCount = (id: string) =>
    doc && keys ? (buildPublicStack(doc, id, pins, keys)?.items.length ?? 0) : 0
  /** Own items on a stack that are not public, so it cannot be shown yet. */
  const privateKeys = (id: string): string[] =>
    doc && keys
      ? Object.entries(doc.placements)
          .filter(([key, p]) => p.stacks.includes(id) && !keys.has(key))
          .map(([key]) => key)
          .sort()
      : []
  const hiddenCount = (id: string) => {
    if (!doc) return 0
    const total = Object.values(doc.placements).filter((p) =>
      p.stacks.includes(id),
    ).length
    return Math.max(
      0,
      total -
        (keys
          ? Object.entries(doc.placements).filter(
              ([key, p]) => p.stacks.includes(id) && keys.has(key),
            ).length
          : 0),
    )
  }

  return {
    ready: published !== null && keys !== null,
    isPublic,
    setPublic,
    busy,
    error,
    notice,
    shownCount,
    hiddenCount,
    privateKeys,
  }
}
