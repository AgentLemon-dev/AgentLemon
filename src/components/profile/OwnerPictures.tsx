import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { PICTURE_UPLOAD_WAIT, type Kind } from '@/lib/pictureFormat'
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
}

export function OwnerPicturesProvider({ children }: { children: ReactNode }) {
  const uid = useAuth().user?.uid
  const [scope, setScope] = useState(uid)
  const raw = usePictureState(uid, uid)
  const { job } = raw
  const [details, setDetails] = useState<ProfileDetails | null>()
  const [displayName, setDisplayName] = useState<string | null>()
  const [uploads, setUploads] = useState<Upload[]>([])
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
    uploads.some((item) => item.state === 'queued' || item.state === 'sending')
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
      job.waiting ||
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
    const next = outbox.current.find(
      (item) => item.state === 'queued' && !removing.has(item.kind),
    )
    if (!next) return
    update((items) =>
      items.map((item) =>
        item.id === next.id
          ? { ...item, state: 'sending', after: job.stamp }
          : item,
      ),
    )
    const work = (async () => {
      try {
        const api = await picturesApi()
        if (!active.current) return
        await api.sendPicture(uid, next.kind, next.blob, next.id)
        update((items) =>
          items.map((item) =>
            item.id === next.id ? { ...item, state: 'sent' } : item,
          ),
        )
      } catch (reason) {
        if (!active.current) return
        if (reason instanceof Error && reason.message === PICTURE_UPLOAD_WAIT) {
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
          update((items) => items.filter((item) => item.id !== next.id))
          setProblems((current) => ({
            ...current,
            [next.kind]:
              next.kind === 'photo'
                ? 'Could not upload the photo. Try again.'
                : 'Could not upload the banner. Try again.',
          }))
        }
      } finally {
        flight.current = undefined
      }
    })()
    flight.current = { kind: next.kind, work }
  }, [
    scope,
    raw.enabled,
    job.ready,
    job.waiting,
    job.stamp,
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
    if (!active.current || !raw.enabled)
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
    const url = URL.createObjectURL(blob)
    try {
      await decodePicture(url, true)
      if (
        !active.current ||
        removing.has(kind) ||
        outbox.current.some(
          (item) => item.kind === kind && item.state !== 'approved',
        )
      )
        throw new Error(`Could not add this ${kind}. Try again.`)
      const id = crypto.randomUUID().replaceAll('-', '')
      urls.add(url)
      setProblems((current) => ({ ...current, [kind]: undefined }))
      update((items) => [
        ...items.filter((item) => item.kind !== kind),
        { id, kind, blob, url, state: 'queued', before: raw[kind].recordId },
      ])
    } catch (reason) {
      URL.revokeObjectURL(url)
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
    if (!item) return picture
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
              problems,
              pictures: {
                ...raw,
                photo: frame('photo'),
                banner: frame('banner'),
                problems,
              },
            }
          : null
      }
    >
      {children}
    </OwnerPicturesContext>
  )
}
