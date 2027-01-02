import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useAuth } from '@/auth/AuthProvider'
import {
  dailyLimitMessage,
  PICTURE_DAILY_LIMIT,
  PICTURE_UPLOAD_WAIT,
  PICTURES_A_DAY,
  type Kind,
} from '@/lib/pictureFormat'
import {
  clearUploads,
  dropUpload,
  keepUpload,
  keptUpload,
  keptUploads,
  oneTabAtATime,
} from '@/lib/pictureOutbox'
import type { ProfileDetails } from '@/lib/profileDetails'
import { avatarPreset } from '@/lib/profilePresets'
import {
  decodePicture,
  OwnerPicturesContext,
  picturesApi,
  usePictureState,
} from './usePictures'

type Upload = {
  id: string
  kind: Kind
  blob: Blob
  url: string
  state: 'queued' | 'sending' | 'sent' | 'approved'
  after?: string
  before?: string
  /** Also saved in this browser, so a reload does not lose it. */
  kept: boolean
}

/** Worth another try on its own: a busy queue, or no connection. */
const canRetry = (reason: unknown) =>
  reason instanceof Error &&
  (reason.message === PICTURE_UPLOAD_WAIT ||
    ('code' in reason && reason.code === 'unavailable'))

export function OwnerPicturesProvider({ children }: { children: ReactNode }) {
  const uid = useAuth().user?.uid
  const [scope, setScope] = useState(uid)
  const raw = usePictureState(uid, uid)
  const { job } = raw
  const [details, setDetails] = useState<ProfileDetails | null>()
  const [displayName, setDisplayName] = useState<string | null>()
  const [uploads, setUploads] = useState<Upload[]>([])
  const [restoredFor, setRestoredFor] = useState<string>()
  const [problems, setProblems] = useState<Partial<Record<Kind, string>>>({})
  // Promises from a previous sign-in must never mutate this user's queue.
  const { outbox, urls, active, flight, removing, retry, timer } = useMemo(
    () => ({
      outbox: { current: [] as Upload[] },
      urls: new Set<string>(),
      active: { current: true },
      flight: {
        current: undefined as { kind: Kind; work: Promise<void> } | undefined,
      },
      removing: new Set<Kind>(),
      retry: { current: false },
      timer: { current: undefined as number | undefined },
    }),
    [uid],
  )

  const update = useCallback(
    (change: (items: Upload[]) => Upload[]) => {
      if (!active.current) return
      outbox.current = change(outbox.current)
      setUploads(outbox.current)
    },
    [active, outbox],
  )

  useEffect(() => {
    active.current = true
    setScope(uid)
    setDetails(undefined)
    setDisplayName(undefined)
    setUploads([])
    setProblems({})
    if (!uid) return
    let current = true
    void import('@/services/profileDetails')
      .then((api) => api.getProfileDetails(uid))
      .then((value) => {
        if (current) setDetails(value)
      })
      .catch(() => {
        if (current) setDetails(null)
      })
    const ownedUrls = urls
    return () => {
      current = false
      active.current = false
      window.clearTimeout(timer.current)
      for (const url of ownedUrls) URL.revokeObjectURL(url)
      ownedUrls.clear()
    }
  }, [uid, active, timer, urls])

  // Pictures from before a reload that still wait for their turn.
  const lastUid = useRef<string>(undefined)
  useEffect(() => {
    // Signed out or switched accounts. Not on a plain start: a slow sign-in
    // also begins without a user, and its pictures must survive.
    if (uid || lastUid.current) void clearUploads(uid).catch(() => {})
    lastUid.current = uid
    if (!uid) return
    let current = true
    async function restore(owner: string) {
      for (const item of await keptUploads(owner)) {
        const blob = new Blob([item.bytes], { type: 'image/jpeg' })
        const url = URL.createObjectURL(blob)
        try {
          await decodePicture(url, true)
        } catch {
          URL.revokeObjectURL(url)
          await dropUpload(owner, item.kind, item.id)
          continue
        }
        if (!current) return URL.revokeObjectURL(url)
        urls.add(url)
        const { id, kind, before } = item
        update((items) => [
          ...items,
          { id, kind, blob, before, url, state: 'queued', kept: true },
        ])
      }
    }
    void restore(uid)
      .catch(() => {})
      .finally(() => {
        if (current) setRestoredFor(uid)
      })
    return () => {
      current = false
      setRestoredFor(undefined)
    }
  }, [uid, update, urls])
  const restored = restoredFor === uid

  const usesInitial = Boolean(avatarPreset(details?.avatar))
  useEffect(() => {
    if (!uid || scope !== uid || !usesInitial || displayName !== undefined)
      return
    let current = true
    void import('@/services/profiles')
      .then((api) => api.getProfile(uid))
      .then(
        (profile) => {
          if (current)
            setDisplayName((name) => name ?? profile?.display_name ?? null)
        },
        () => {
          if (current) setDisplayName((name) => name ?? null)
        },
      )
    return () => {
      current = false
    }
  }, [uid, scope, usesInitial, displayName])

  const unsent =
    scope === uid &&
    uploads.some(
      (item) =>
        !item.kept && (item.state === 'queued' || item.state === 'sending'),
    )
  useEffect(() => {
    if (!unsent) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsent])

  const photoReady = raw.photo.currentId
  const bannerReady = raw.banner.currentId
  const photoBlocked = raw.photo.blocked
  const bannerBlocked = raw.banner.blocked

  useEffect(() => {
    if (scope !== uid || !job.kind || !job.problem) return
    const kind = job.kind
    const message = (kind === 'photo' ? 'Photo: ' : 'Banner: ') + job.problem
    setProblems((current) =>
      current[kind] === message ? current : { ...current, [kind]: message },
    )
  }, [scope, uid, job.kind, job.problem, job.stamp])

  useEffect(() => {
    if (scope !== uid) return
    for (const item of uploads) {
      if (
        item.state === 'sent' &&
        !job.waiting &&
        job.ready &&
        job.stamp !== item.after
      ) {
        if (job.kind === item.kind && job.state === 'approved')
          update((items) =>
            items.map((entry) =>
              entry.id === item.id ? { ...entry, state: 'approved' } : entry,
            ),
          )
        else update((items) => items.filter((entry) => entry.id !== item.id))
      } else if (item.state === 'approved') {
        const ready = item.kind === 'photo' ? photoReady : bannerReady
        const blocked = item.kind === 'photo' ? photoBlocked : bannerBlocked
        if (blocked || (ready && ready !== item.before))
          update((items) => items.filter((entry) => entry.id !== item.id))
      }
    }
  }, [
    scope,
    uid,
    uploads,
    job.waiting,
    job.ready,
    job.stamp,
    job.kind,
    job.state,
    photoReady,
    bannerReady,
    photoBlocked,
    bannerBlocked,
    update,
  ])

  useEffect(() => {
    const retained = new Set(outbox.current.map((item) => item.url))
    for (const url of urls) {
      if (retained.has(url)) continue
      URL.revokeObjectURL(url)
      urls.delete(url)
    }
  }, [uploads, urls, outbox])

  useEffect(() => {
    if (
      !uid ||
      scope !== uid ||
      !raw.enabled ||
      !job.ready ||
      !restored ||
      flight.current ||
      retry.current
    )
      return
    // Wait for the server to show the outcome of the last submitted ticket.
    if (
      outbox.current.some(
        (item) => item.state === 'sent' && item.after === job.stamp,
      )
    )
      return
    const queued = outbox.current.filter(
      (item) => item.state === 'queued' && !removing.has(item.kind),
    )
    // A reload can cut off an upload that already holds the ticket. Finish it.
    const cutOff = job.pending && queued.find((item) => item.id === job.id)
    const next = job.waiting ? cutOff : queued[0]
    if (!next) return
    update((items) =>
      items.map((item) =>
        item.id === next.id
          ? {
              ...item,
              state: 'sending',
              after: cutOff ? 'cut off' : job.stamp,
            }
          : item,
      ),
    )
    const work = oneTabAtATime(uid, async () => {
      try {
        const api = await picturesApi()
        if (!active.current) return
        // Another tab may have sent or removed it already.
        const gone =
          next.kept &&
          (await keptUpload(uid, next.kind).then(
            (kept) => kept?.id !== next.id,
            () => false,
          ))
        if (!active.current) return
        if (gone) {
          update((items) => items.filter((item) => item.id !== next.id))
          return
        }
        await api.sendPicture(uid, next.kind, next.blob, next.id)
        update((items) =>
          items.map((item) =>
            item.id === next.id ? { ...item, state: 'sent' } : item,
          ),
        )
        await dropUpload(uid, next.kind, next.id).catch(() => {})
      } catch (reason) {
        if (!active.current) return
        if (canRetry(reason)) {
          retry.current = true
          update((items) =>
            items.map((item) =>
              item.id === next.id ? { ...item, state: 'queued' } : item,
            ),
          )
          timer.current = window.setTimeout(() => {
            retry.current = false
            update((items) => [...items])
          }, 1000)
        } else {
          const limit =
            reason instanceof Error && reason.message === PICTURE_DAILY_LIMIT
          update((items) => items.filter((item) => item.id !== next.id))
          setProblems((current) => ({
            ...current,
            [next.kind]: limit
              ? `The ${next.kind} was not uploaded. ${dailyLimitMessage()}`
              : `Could not upload the ${next.kind}. Try again.`,
          }))
          await dropUpload(uid, next.kind, next.id).catch(() => {})
        }
      }
    })
      .catch(() => {})
      .finally(() => {
        flight.current = undefined
        // Look for the next picture, now that this one is out of the way.
        update((items) => [...items])
      })
    flight.current = { kind: next.kind, work }
  }, [
    scope,
    raw.enabled,
    job.ready,
    job.waiting,
    job.pending,
    job.id,
    job.stamp,
    restored,
    uid,
    uploads,
    update,
    active,
    flight,
    outbox,
    removing,
    retry,
    timer,
  ])

  async function enqueue(kind: Kind, blob: Blob) {
    if (import.meta.env?.VITE_PRACTICE === '1')
      throw new Error(
        'Photo and banner uploads are unavailable on the practice site.',
      )
    if (!uid || !active.current || !raw.enabled || !restored)
      throw new Error('Picture uploads are unavailable.')
    if (
      (job.waiting && job.kind === kind) ||
      outbox.current.some(
        (item) => item.kind === kind && item.state !== 'approved',
      )
    )
      throw new Error(
        `A ${kind} is already waiting. Remove it before choosing another.`,
      )
    // Refuse it now. Otherwise it would show, then vanish when its turn came.
    const ahead = outbox.current.filter(
      (item) =>
        (item.state === 'queued' || item.state === 'sending') &&
        item.id !== job.id,
    ).length
    if (job.sentToday + ahead >= PICTURES_A_DAY)
      throw new Error(dailyLimitMessage())
    const id = crypto.randomUUID().replaceAll('-', '')
    const url = URL.createObjectURL(blob)
    try {
      await decodePicture(url, true)
      const before = raw[kind].recordId
      const kept = await keepUpload(uid, {
        id,
        kind,
        bytes: await blob.arrayBuffer(),
        before,
        at: Date.now(),
      }).then(
        () => true,
        () => false,
      )
      if (
        !active.current ||
        removing.has(kind) ||
        outbox.current.some(
          (item) => item.kind === kind && item.state !== 'approved',
        )
      )
        throw new Error(`Could not add this ${kind}. Try again.`)
      urls.add(url)
      setProblems((current) => ({ ...current, [kind]: undefined }))
      update((items) => [
        ...items.filter((item) => item.kind !== kind),
        { id, kind, blob, url, state: 'queued', before, kept },
      ])
    } catch (reason) {
      URL.revokeObjectURL(url)
      await dropUpload(uid, kind, id).catch(() => {})
      throw reason
    }
  }

  async function remove(kind: Kind) {
    if (!uid || removing.has(kind)) return
    removing.add(kind)
    try {
      if (flight.current?.kind === kind) await flight.current.work
      const api = await picturesApi()
      await api.removePicture(uid, kind)
      await dropUpload(uid, kind).catch(() => {})
      if (job.kind === kind) job.markRemoved()
      update((items) => items.filter((item) => item.kind !== kind))
      if (active.current)
        setProblems((current) => ({ ...current, [kind]: undefined }))
    } finally {
      removing.delete(kind)
      update((items) => [...items])
    }
  }

  function frame(kind: Kind) {
    const picture = raw[kind]
    const item = raw.enabled
      ? uploads.find((entry) => entry.kind === kind)
      : undefined
    if (!item)
      return restored ? picture : { ...picture, url: undefined, loading: true }
    const settled =
      item.state === 'sent' &&
      !job.waiting &&
      job.ready &&
      job.stamp !== item.after
    const approved =
      item.state === 'approved' ||
      (settled && job.kind === kind && job.state === 'approved')
    if (
      (item.state === 'sent' &&
        job.id === item.id &&
        (job.expired || job.state === 'cancel')) ||
      (settled && !approved) ||
      (approved &&
        (picture.blocked ||
          (picture.currentId && picture.currentId !== item.before)))
    )
      return picture
    return {
      ...picture,
      url: item.url,
      private: !approved,
      uploaded: true,
      loading: false,
    }
  }

  // An earlier picture's problem would read as being about the new one.
  const shownProblems = Object.fromEntries(
    Object.entries(problems).filter(
      ([kind]) => !uploads.some((item) => item.kind === kind),
    ),
  ) as typeof problems

  return (
    <OwnerPicturesContext
      value={
        uid && scope === uid
          ? {
              uid,
              details,
              setDetails,
              displayName,
              setDisplayName: (name) => {
                if (active.current) setDisplayName(name)
              },
              enqueue,
              remove,
              problems: shownProblems,
              pictures: {
                ...raw,
                photo: frame('photo'),
                banner: frame('banner'),
                problems: shownProblems,
              },
            }
          : null
      }
    >
      {children}
    </OwnerPicturesContext>
  )
}
