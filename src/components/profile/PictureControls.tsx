import { useEffect, useRef, useState } from 'react'
import { primaryButton, secondaryButton } from '@/components/studio/parts'
import { draw, exportPicture, openPhoto } from '@/lib/pictureCrop'
import { PICTURE_UPLOAD_WAIT, type Kind } from '@/lib/pictureFormat'
import {
  picturesApi,
  usePictureRecord,
  type ProfilePictures,
} from './usePictures'

export const PICTURE_UPLOAD_MESSAGE_ID = 'picture-upload-wait'

function explainWait() {
  document.getElementById(PICTURE_UPLOAD_MESSAGE_ID)?.focus()
}

export function PictureSwitch() {
  const config = usePictureRecord('config/pictures')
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
            void picturesApi()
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

export function PictureEditor({
  uid,
  kind,
  pictures,
}: {
  uid: string
  kind: Kind
  pictures: ProfilePictures
}) {
  const { enabled, job } = pictures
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
  async function change(remove = false) {
    if (!remove && job.waiting) return explainWait()
    setBusy(true)
    setError('')
    try {
      const m = await picturesApi()
      if (remove) {
        await m.removePicture(uid, kind)
        if (job.kind === kind) job.markRemoved()
      } else
        await m.sendPicture(
          uid,
          kind,
          await exportPicture(canvas.current!, kind),
        )
      setSource(undefined)
    } catch (reason) {
      setError(
        reason instanceof Error && reason.message === PICTURE_UPLOAD_WAIT
          ? PICTURE_UPLOAD_WAIT
          : 'Could not save this picture. Check your connection and daily limit, then try again.',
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
            disabled={busy}
            aria-describedby={
              job.waiting ? PICTURE_UPLOAD_MESSAGE_ID : undefined
            }
            accept="image/jpeg,image/png,image/webp"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              if (job.waiting) return explainWait()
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
        {(pictures[kind].uploaded || (job.waiting && job.kind === kind)) && (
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
        Members see approved uploads. Remove yours to show the preset again.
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
                aria-label="Computer banner crop"
                // A full-width profile is 77rem wide inside its page padding.
                className="aspect-[77/17.625] h-auto w-full rounded-lg object-cover"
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
              disabled={busy}
              aria-describedby={
                job.waiting ? PICTURE_UPLOAD_MESSAGE_ID : undefined
              }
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
      {error && (!job.waiting || error !== PICTURE_UPLOAD_WAIT) && (
        <p role="status">{error}</p>
      )}
    </div>
  )
}
