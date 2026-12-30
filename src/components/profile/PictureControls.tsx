import { useEffect, useRef, useState } from 'react'
import { primaryButton, secondaryButton } from '@/components/studio/parts'
import { draw, exportPicture, openPhoto } from '@/lib/pictureCrop'
import type { Kind } from '@/lib/pictureFormat'

const api = () => import('@/services/pictures')
function useRecord(path?: string) {
  const [value, set] = useState<{
    path: string
    data: Record<string, unknown>
  }>()
  useEffect(() => {
    if (!path) return
    let active = true
    let stop: (() => void) | undefined
    void api()
      .then((m) => {
        if (active) stop = m.watch(path, (data) => set({ path, data }))
      })
      .catch(() => {})
    return () => {
      active = false
      stop?.()
    }
  }, [path])
  return value?.path === path ? value?.data : undefined
}

export function PictureSwitch() {
  const config = useRecord('config/pictures')
  const [failed, setFailed] = useState(false)
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Profile pictures</h2>
      <p>
        Enable only after Storage, deletion and review have been verified.
        Turning this off hides uploads and pauses checks.
      </p>
      <label className="flex min-h-11 items-center gap-3">
        <input
          type="checkbox"
          disabled={!config}
          checked={config?.enabled === true}
          onChange={(e) => {
            const checked = e.target.checked
            setFailed(false)
            void api()
              .then((m) => m.enablePictures(checked))
              .catch(() => setFailed(true))
          }}
        />
        Allow photo and banner uploads
      </label>
      {failed && <p role="alert">Could not change the setting.</p>}
    </section>
  )
}

function useImage(
  uid: string | undefined,
  kind: Kind,
  admin: boolean | undefined,
) {
  const data = useRecord(uid && `picture_images/${uid}_${kind}`)
  const hash = typeof data?.hash === 'string' ? data.hash : undefined
  const ban = useRecord(hash && 'picture_bans/' + hash)
  const id =
    hash &&
    ban?.missing === true &&
    !data?.removed &&
    typeof data?.id === 'string'
      ? data.id
      : undefined
  const [shown, show] = useState<string>()
  const [loaded, set] = useState<{ id: string; url: string }>()
  const allowed = admin === false || (admin === true && shown === id)
  useEffect(() => {
    if (!uid || !id || !allowed) return
    let active = true,
      url = ''
    void api()
      .then((m) => m.loadPicture(uid, kind, id))
      .then((blob) => {
        if (!active) return
        url = URL.createObjectURL(blob)
        set({ id, url })
      })
      .catch(() => {})
    return () => {
      active = false
      if (url) {
        URL.revokeObjectURL(url)
        set((previous) => (previous?.url === url ? undefined : previous))
      }
    }
  }, [uid, kind, id, allowed])
  async function act(locked: boolean) {
    const message = locked
      ? 'Child abuse image: preserve in locked storage and block uploads? Do not download, copy or forward. Report immediately to the NCMEC CyberTipline.'
      : 'Take down this picture and all exact copies and prevent reupload?'
    if (uid && hash && window.confirm(message)) {
      try {
        await (await api()).takeDown(uid, kind, hash, locked)
      } catch {
        window.alert('Could not take down this picture. Try again.')
      }
    }
  }
  const controls =
    admin && id ? (
      <div className="my-2 flex flex-wrap gap-2 text-sm">
        <button
          className={secondaryButton}
          onClick={() => show(allowed ? undefined : id)}
        >
          {allowed ? 'Hide' : 'Show'} {kind}
        </button>
        <button className={secondaryButton} onClick={() => void act(false)}>
          Take down {kind}
        </button>
        <button className={secondaryButton} onClick={() => void act(true)}>
          Child abuse image ({kind})
        </button>
        <p>
          Do not download, copy or forward. Report child abuse images
          immediately to the{' '}
          <a
            className="underline"
            href="https://report.cybertip.org/"
            target="_blank"
            rel="noreferrer"
          >
            NCMEC CyberTipline
          </a>
          .
        </p>
      </div>
    ) : null
  return {
    url: allowed && id && loaded?.id === id ? loaded.url : undefined,
    controls,
  }
}
export function usePictures(owner?: string, viewer?: string) {
  const config = useRecord(owner && viewer ? 'config/pictures' : undefined)
  const uid = config?.enabled === true && viewer ? owner : undefined
  const role = useRecord(uid && viewer ? 'admins/' + viewer : undefined)
  const admin = role ? role.missing !== true : undefined
  const photo = useImage(uid, 'photo', admin)
  const banner = useImage(uid, 'banner', admin)
  const mine = uid && uid === viewer
  const job = useRecord(mine ? 'picture_jobs/' + uid : undefined)
  const notice = useRecord(mine ? 'picture_notices/' + uid : undefined)
  const controls = (
    <>
      {photo.controls}
      {banner.controls}
      {mine && (
        <div role="status" className="text-sm">
          <Status state={job?.state} />
          {notice?.kind && typeof notice.kind === 'string' ? (
            <p>Your {notice.kind} was removed.</p>
          ) : null}
        </div>
      )}
    </>
  )
  return { photo: photo.url, banner: banner.url, controls }
}

function Status({ state }: { state: unknown }) {
  if (state === 'pending') return <p>Checking your picture</p>
  if (state === 'rejected')
    return <p>This picture can't be used. Try a different one.</p>
  return null
}

export function PictureEditor({ uid, kind }: { uid: string; kind: Kind }) {
  const enabled = useRecord('config/pictures')?.enabled === true
  const job = useRecord(enabled ? 'picture_jobs/' + uid : undefined)
  const image = useRecord(enabled ? `picture_images/${uid}_${kind}` : undefined)
  const [source, setSource] = useState<ImageBitmap>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [x, setX] = useState(50),
    [y, setY] = useState(50),
    [zoom, setZoom] = useState(1)
  const canvas = useRef<HTMLCanvasElement>(null),
    desktop = useRef<HTMLCanvasElement>(null)
  const travel = useRef([0, 0])
  const start = useRef([0, 0, 0, 0])
  useEffect(() => () => source?.close(), [source])
  useEffect(() => {
    if (source && canvas.current) {
      travel.current = draw(canvas.current, source, kind, x, y, zoom)
      if (desktop.current) draw(desktop.current, source, kind, x, y, zoom)
    }
  }, [source, x, y, zoom, kind])
  if (!enabled) return null
  const waiting = job?.state === 'pending' || job?.state === 'cancel'
  async function change(remove = false) {
    setBusy(true)
    setError('')
    try {
      const m = await api()
      if (remove) await m.removePicture(uid, kind)
      else
        await m.sendPicture(
          uid,
          kind,
          await exportPicture(canvas.current!, kind),
        )
      setSource(undefined)
    } catch {
      setError(
        'Could not save this picture. Check your connection and daily limit, then try again.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="my-3 space-y-3 rounded-2xl border border-line p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <label className={secondaryButton + ' relative focus-within:ring-2'}>
          Upload {kind}
          <input
            aria-label={'Upload ' + kind}
            className="absolute inset-0 w-full cursor-pointer opacity-0"
            type="file"
            disabled={busy || waiting}
            accept="image/jpeg,image/png,image/webp"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              setBusy(true)
              setError('')
              setSource(undefined)
              try {
                setSource(await openPhoto(file))
                setX(50)
                setY(50)
                setZoom(1)
              } catch {
                setError('Choose a still JPEG, PNG or WebP up to 20 MB.')
              } finally {
                setBusy(false)
              }
            }}
          />
        </label>
        {((!!image?.id && !image.removed) ||
          (waiting && job?.kind === kind)) && (
          <button
            type="button"
            className={secondaryButton}
            disabled={busy}
            onClick={() => void change(true)}
          >
            Remove {kind}
          </button>
        )}
      </div>
      <p className="text-fg-muted">
        Only signed-in members see uploads. Remove your upload to show the
        preset again.
      </p>
      {source && (
        <>
          {kind === 'banner' && <p>Phone</p>}
          <canvas
            ref={canvas}
            aria-label={'Crop ' + kind}
            className={
              'mx-auto block touch-none cursor-move object-cover ' +
              (kind === 'photo'
                ? 'size-40 rounded-full'
                : 'aspect-[3/1] h-auto w-full rounded-lg')
            }
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              start.current = [e.clientX, e.clientY, x, y]
            }}
            onPointerMove={(e) => {
              const c = e.currentTarget
              if (!c.hasPointerCapture(e.pointerId)) return
              const [left, top, a, b] = start.current
              const clamp = (n: number) => Math.max(0, Math.min(100, n))
              if (travel.current[0] > 0)
                setX(
                  clamp(
                    a +
                      ((left - e.clientX) * 100) /
                        (travel.current[0] * c.clientWidth),
                  ),
                )
              if (travel.current[1] > 0)
                setY(
                  clamp(
                    b +
                      ((top - e.clientY) * 100) /
                        (travel.current[1] * c.clientHeight),
                  ),
                )
            }}
          />
          {kind === 'banner' && (
            <>
              <p>Computer</p>
              <canvas
                ref={desktop}
                className="aspect-[7/1] h-auto w-full rounded-lg object-cover"
              />
            </>
          )}
          {(
            [
              ['Zoom', zoom, setZoom],
              ['Horizontal', x, setX],
              ['Vertical', y, setY],
            ] as const
          ).map(([label, value, set]) => (
            <label
              className="flex items-center justify-between gap-2"
              key={label}
            >
              {label}
              <input
                type="range"
                className="min-h-8 w-2/3"
                min={label === 'Zoom' ? 1 : 0}
                max={label === 'Zoom' ? 4 : 100}
                step={label === 'Zoom' ? 0.05 : 1}
                value={value}
                onChange={(e) => set(Number(e.target.value))}
              />
            </label>
          ))}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={primaryButton}
              disabled={busy || waiting}
              onClick={() => void change()}
            >
              Send {kind}
            </button>
            <button
              type="button"
              className={secondaryButton}
              disabled={busy}
              onClick={() => setSource(undefined)}
            >
              Cancel crop
            </button>
          </div>
        </>
      )}
      <div role="status">
        {job?.kind === kind && <Status state={job.state} />}
        {error}
      </div>
    </div>
  )
}
