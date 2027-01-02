import { createContext, useContext, useEffect, useState } from 'react'
import type { ProfileDetails } from '@/lib/profileDetails'
import { sentToday, type Kind } from '@/lib/pictureFormat'

export const picturesApi = () => import('@/services/pictures')

// Leave time for a scheduled check and a retry before cancelling a ticket.
const REVIEW_LIMIT = 20 * 60_000
const FIRST_RETRY = 250
const LAST_RETRY = 30_000

export function usePictureRecord(path?: string) {
  const [value, setValue] = useState<{
    path: string
    data: Record<string, unknown> | undefined
  }>()
  useEffect(() => {
    if (!path) return
    let active = true
    let stop: (() => void) | undefined
    void picturesApi()
      .then((api) => {
        if (active) stop = api.watch(path, (data) => setValue({ path, data }))
      })
      .catch(() => {})
    return () => {
      active = false
      stop?.()
    }
  }, [path])
  return value?.path === path ? value?.data : undefined
}

type DecodedPicture = { uid: string; id: string; url: string; hash?: string }

export async function decodePicture(url: string, privateUrl: boolean) {
  const image = new Image()
  if (!privateUrl) image.referrerPolicy = 'no-referrer'
  image.src = url
  await image.decode()
}

function useDecodedPicture(
  uid: string | undefined,
  id: string | undefined,
  kind: Kind | 'waiting',
  hash?: string,
  discard = false,
) {
  const [loaded, setLoaded] = useState<DecodedPicture>()
  useEffect(() => {
    if (!uid || !id) return
    const owner = uid
    const picture = id
    let active = true
    let timer: number | undefined

    async function load(delay: number) {
      let url: string | undefined
      try {
        const api = await picturesApi()
        if (!active) return
        const blob =
          kind === 'waiting'
            ? await api.loadWaitingPicture(owner, picture)
            : await api.loadPicture(owner, kind, picture)
        if (!active) return
        url = URL.createObjectURL(blob)
        await decodePicture(url, true)
        if (active) {
          setLoaded({ uid: owner, id: picture, url, hash })
          url = undefined
        }
      } catch {
        if (active)
          timer = window.setTimeout(
            () => void load(Math.min(delay * 2, LAST_RETRY)),
            delay,
          )
      } finally {
        if (url) URL.revokeObjectURL(url)
      }
    }

    void load(FIRST_RETRY)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [uid, id, kind, hash])

  useEffect(() => {
    if (!uid || discard) setLoaded(undefined)
  }, [uid, discard])

  useEffect(
    () => () => {
      if (loaded) URL.revokeObjectURL(loaded.url)
    },
    [loaded],
  )

  return loaded?.uid === uid ? loaded : undefined
}

function useApprovedPicture(
  uid: string | undefined,
  kind: Kind,
  covered: boolean,
  reviewEntry: number | undefined,
) {
  const data = usePictureRecord(uid && `picture_images/${uid}_${kind}`)
  const hash = typeof data?.hash === 'string' ? data.hash : undefined
  const recordId =
    !data?.removed && typeof data?.id === 'string' ? data.id : undefined
  const ban = usePictureRecord(recordId && hash && 'picture_bans/' + hash)
  const id = ban?.missing === true ? recordId : undefined
  const revealKey = JSON.stringify([uid, data?.id, reviewEntry])
  const [revealed, setRevealed] = useState('')
  const hidden = covered && revealed !== revealKey
  const blocked = Boolean(data?.removed || (ban && ban.missing !== true))
  const loaded = useDecodedPicture(
    uid,
    hidden ? undefined : id,
    kind,
    hash,
    hidden || blocked || data?.missing === true,
  )
  const oldBan = usePictureRecord(loaded?.hash && 'picture_bans/' + loaded.hash)
  const current = id && loaded?.id === id ? loaded : undefined
  const previous =
    reviewEntry === undefined &&
    recordId &&
    !blocked &&
    oldBan?.missing === true
      ? loaded
      : undefined
  const url = hidden ? undefined : (current ?? previous)?.url
  return {
    url,
    recordId,
    currentId: current?.id,
    blocked,
    loading: Boolean(uid && (!data || (recordId && !blocked && !url))),
    uploaded: Boolean(recordId && !blocked),
    hidden,
    show: () => setRevealed(revealKey),
    hash: id ? hash : undefined,
    private: false,
  }
}

function jobTime(at: unknown): number | undefined {
  if (
    at &&
    typeof at === 'object' &&
    'toMillis' in at &&
    typeof at.toMillis === 'function'
  )
    return at.toMillis()
}

function useReviewDeadline(deadline: number | undefined) {
  const [elapsed, setElapsed] = useState<number>()
  useEffect(() => {
    if (deadline === undefined || deadline <= Date.now()) return
    const timer = window.setTimeout(
      () => setElapsed(deadline),
      deadline - Date.now(),
    )
    return () => window.clearTimeout(timer)
  }, [deadline])
  return (
    deadline !== undefined && (deadline === elapsed || deadline <= Date.now())
  )
}

function useOwnerPictureJob(uid: string | undefined) {
  const data = usePictureRecord(uid && 'picture_jobs/' + uid)
  const notice = usePictureRecord(uid && 'picture_notices/' + uid)
  const kind: Kind | undefined =
    data?.kind === 'photo' || data?.kind === 'banner' ? data.kind : undefined
  const id = typeof data?.id === 'string' ? data.id : undefined
  const at = jobTime(data?.at)
  const pending = data?.state === 'pending'
  const waiting = pending || data?.state === 'cancel'
  const [cancelledByUser, setCancelledByUser] = useState<string>()
  const ticket = uid && at !== undefined ? `${uid}/${at}` : undefined
  const expired = useReviewDeadline(
    waiting && at !== undefined ? at + REVIEW_LIMIT : undefined,
  )

  useEffect(() => {
    if (!uid || !id || !pending || !expired) return
    const owner = uid
    const ticketId = id
    let active = true
    let timer: number | undefined
    async function cancel() {
      try {
        const api = await picturesApi()
        if (active) await api.cancelPicture(owner, ticketId)
      } catch {
        if (active) timer = window.setTimeout(() => void cancel(), LAST_RETRY)
      }
    }
    void cancel()
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [uid, id, pending, expired])

  const removed = ticket !== undefined && ticket === cancelledByUser
  const failed =
    data?.state === 'failed' ||
    (!removed &&
      (expired ||
        (data?.state === 'cancelled' &&
          at !== undefined &&
          Date.now() >= at + REVIEW_LIMIT)))
  return {
    kind,
    id,
    state: data?.state,
    stamp: ticket,
    ready: data !== undefined,
    sentToday:
      typeof data?.count === 'number' && at !== undefined
        ? sentToday(data.count, at)
        : 0,
    pending: pending && !expired,
    expired,
    waiting,
    // Suppress a timeout message after an explicit remove in this view.
    markRemoved: () => setCancelledByUser(ticket),
    problem:
      data?.state === 'rejected'
        ? "This picture can't be used. Try a different one."
        : failed
          ? "We couldn't check this picture. Try uploading it again."
          : undefined,
    notice:
      notice?.kind === 'photo' || notice?.kind === 'banner'
        ? notice.kind
        : undefined,
  }
}

function useOwnerPreview(
  uid: string | undefined,
  kind: Kind,
  job: ReturnType<typeof useOwnerPictureJob>,
  picture: ReturnType<typeof useApprovedPicture>,
) {
  const activeId = job.pending && job.kind === kind ? job.id : undefined
  const [handoff, setHandoff] = useState<{
    id: string
    before?: string
    approved?: boolean
  }>()
  const replaced = Boolean(
    handoff &&
    picture.currentId &&
    picture.currentId === picture.recordId &&
    picture.currentId !== handoff.before,
  )
  const discarded =
    (!activeId && (picture.blocked || replaced)) ||
    (job.kind === kind &&
      (job.expired ||
        job.state === 'rejected' ||
        job.state === 'failed' ||
        job.state === 'cancel' ||
        job.state === 'cancelled'))
  const loaded = useDecodedPicture(
    uid,
    activeId,
    'waiting',
    undefined,
    discarded,
  )
  const current = activeId && loaded?.id === activeId ? loaded : undefined
  const approved = job.kind === kind && job.state === 'approved'
  useEffect(() => {
    if (current)
      setHandoff((previous) =>
        previous?.id === current.id && (previous.before || !picture.recordId)
          ? previous
          : { id: current.id, before: picture.recordId },
      )
    else if (discarded || (job.kind === kind && !job.waiting && !approved))
      setHandoff(undefined)
    else if (approved)
      setHandoff((previous) =>
        previous && !previous.approved
          ? { ...previous, approved: true }
          : previous,
      )
  }, [current, approved, discarded, job.kind, job.waiting, picture.recordId])

  const transitioning =
    loaded &&
    !discarded &&
    (approved || (handoff?.id === loaded.id && handoff.approved))
  const preview = current?.url ?? (transitioning ? loaded?.url : undefined)
  return {
    ...picture,
    url: preview ?? (activeId ? undefined : picture.url),
    private: Boolean(current),
    uploaded: Boolean(preview || picture.uploaded || activeId),
    loading: (picture.loading || Boolean(activeId)) && !preview,
  }
}

export function usePictureState(
  owner?: string,
  viewer?: string,
  reviewEntry?: number,
  photoOnly = false,
) {
  const config = usePictureRecord(
    import.meta.env?.VITE_PRACTICE !== '1' && owner && viewer
      ? 'config/pictures'
      : undefined,
  )
  const enabled = config?.enabled === true
  const uid =
    viewer && (enabled || reviewEntry !== undefined) ? owner : undefined
  const role = usePictureRecord(
    !photoOnly && viewer && (owner || reviewEntry !== undefined)
      ? 'admins/' + viewer
      : undefined,
  )
  const admin = role !== undefined && role.missing !== true
  // A linked report stays covered while the admin role is being verified.
  const covered = Boolean(
    viewer && reviewEntry !== undefined && role?.missing !== true,
  )
  const photo = useApprovedPicture(uid, 'photo', covered, reviewEntry)
  const banner = useApprovedPicture(
    photoOnly ? undefined : uid,
    'banner',
    covered,
    reviewEntry,
  )
  const own =
    uid === viewer && reviewEntry === undefined && !photoOnly ? uid : undefined
  const job = useOwnerPictureJob(own)
  const ownPhoto = useOwnerPreview(own, 'photo', job, photo)
  const ownBanner = useOwnerPreview(own, 'banner', job, banner)
  const loading =
    Boolean(
      import.meta.env?.VITE_PRACTICE !== '1' &&
      owner &&
      viewer &&
      config === undefined,
    ) || Boolean(own && !job.ready)
  return {
    enabled,
    admin,
    job,
    photo: { ...ownPhoto, loading: loading || ownPhoto.loading },
    banner: { ...ownBanner, loading: loading || ownBanner.loading },
  }
}

export type ProfilePictures = ReturnType<typeof usePictureState> & {
  problems?: Partial<Record<Kind, string>>
}

export const OwnerPicturesContext = createContext<{
  uid: string
  pictures: ProfilePictures
  details: ProfileDetails | null | undefined
  setDetails: (details: ProfileDetails) => void
  displayName: string | null | undefined
  setDisplayName: (name: string) => void
  enqueue: (kind: Kind, blob: Blob) => Promise<void>
  remove: (kind: Kind) => Promise<void>
  problems: Partial<Record<Kind, string>>
} | null>(null)

export function useOwnerPictures() {
  return useContext(OwnerPicturesContext)
}

export function usePictures(
  owner?: string,
  viewer?: string,
  reviewEntry?: number,
  photoOnly = false,
) {
  const own = useOwnerPictures()
  const shared =
    own && owner === viewer && owner === own.uid && reviewEntry === undefined
  const pictures = usePictureState(
    shared ? undefined : owner,
    shared ? undefined : viewer,
    reviewEntry,
    photoOnly,
  )
  return shared ? own.pictures : pictures
}
