import { useEffect, useState } from 'react'
import type { Kind } from '@/lib/pictureFormat'

export const picturesApi = () => import('@/services/pictures')

// Time for the normal dispatch, its timer backup, and a retry. The Storage
// ticket's shorter deadline controls the upload itself.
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

function usePictureUrl(
  uid: string | undefined,
  id: string | undefined,
  kind: Kind | 'waiting',
) {
  const [loaded, setLoaded] = useState<{ key: string; url: string }>()
  const key = uid && id ? `${uid}/${kind}/${id}` : undefined
  useEffect(() => {
    if (!uid || !id || !key) return
    const owner = uid
    const picture = id
    const request = key
    let active = true
    let url = ''
    let timer: number | undefined

    async function load(delay: number) {
      try {
        const api = await picturesApi()
        if (!active) return
        const blob =
          kind === 'waiting'
            ? await api.loadWaitingPicture(owner, picture)
            : await api.loadPicture(owner, kind, picture)
        if (!active) return
        url = URL.createObjectURL(blob)
        setLoaded({ key: request, url })
      } catch {
        // The ticket arrives before its bytes do. Keep trying only while
        // this uploader is viewing this exact pending ticket.
        if (active && kind === 'waiting')
          timer = window.setTimeout(
            () => void load(Math.min(delay * 2, LAST_RETRY)),
            delay,
          )
      }
    }
    void load(FIRST_RETRY)
    return () => {
      active = false
      window.clearTimeout(timer)
      if (url) {
        URL.revokeObjectURL(url)
        setLoaded((current) => (current?.url === url ? undefined : current))
      }
    }
  }, [uid, id, kind, key])
  return key && loaded?.key === key ? loaded.url : undefined
}

function useApprovedPicture(
  uid: string | undefined,
  kind: Kind,
  covered: boolean,
  reviewEntry: number | undefined,
) {
  const data = usePictureRecord(uid && `picture_images/${uid}_${kind}`)
  const hash = typeof data?.hash === 'string' ? data.hash : undefined
  const ban = usePictureRecord(hash && 'picture_bans/' + hash)
  const id =
    hash &&
    ban?.missing === true &&
    !data?.removed &&
    typeof data?.id === 'string'
      ? data.id
      : undefined
  const revealKey = JSON.stringify([uid, data?.id, reviewEntry])
  const [revealed, setRevealed] = useState('')
  const hidden = covered && revealed !== revealKey
  const url = usePictureUrl(uid, hidden ? undefined : id, kind)
  return {
    url,
    uploaded: typeof data?.id === 'string' && !data.removed,
    hidden,
    show: () => setRevealed(revealKey),
    hash: id ? hash : undefined,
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
  const kind =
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

  const url = usePictureUrl(
    uid,
    pending && !expired ? id : undefined,
    'waiting',
  )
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
    waiting,
    url,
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

export function usePictures(
  owner?: string,
  viewer?: string,
  reviewEntry?: number,
) {
  const config = usePictureRecord(
    owner && viewer ? 'config/pictures' : undefined,
  )
  const enabled = config?.enabled === true
  const uid =
    viewer && (enabled || reviewEntry !== undefined) ? owner : undefined
  const role = usePictureRecord(
    viewer && (owner || reviewEntry !== undefined)
      ? 'admins/' + viewer
      : undefined,
  )
  const admin = role !== undefined && role.missing !== true
  // For links opened from an inbox, keep everything covered while the role
  // check is in flight, including pictures that use a Google profile photo.
  const covered = Boolean(
    viewer && reviewEntry !== undefined && role?.missing !== true,
  )
  const photo = useApprovedPicture(uid, 'photo', covered, reviewEntry)
  const banner = useApprovedPicture(uid, 'banner', covered, reviewEntry)
  const job = useOwnerPictureJob(
    uid === viewer && reviewEntry === undefined ? uid : undefined,
  )
  return {
    enabled,
    admin,
    photo: {
      ...photo,
      url: job.kind === 'photo' ? (job.url ?? photo.url) : photo.url,
    },
    banner: {
      ...banner,
      url: job.kind === 'banner' ? (job.url ?? banner.url) : banner.url,
    },
    job,
  }
}

export type ProfilePictures = ReturnType<typeof usePictures>
