import { ChevronDown } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { cn } from '@/components/ui'
import { smallButton, textLink } from '@/components/studio/parts'
import type { Kind } from '@/lib/pictureFormat'
import { picturesApi, type ProfilePictures } from './usePictures'

export function CoveredPicture({
  kind,
  picture,
  className,
  children,
}: {
  kind: Kind
  picture: ProfilePictures[Kind]
  className?: string
  children: ReactNode
}) {
  if (!picture.hidden) return children
  return (
    <div className={cn('grid place-items-center bg-surface-2', className)}>
      <button type="button" className={smallButton} onClick={picture.show}>
        Show {kind}
      </button>
    </div>
  )
}

export function PictureTakedowns({
  owner,
  pictures,
  menu = false,
  onAction,
}: {
  owner: string
  pictures: ProfilePictures
  menu?: boolean
  onAction?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>()
  const details = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)
  const available = (['photo', 'banner'] as const).filter(
    (kind) => pictures[kind].hash,
  )

  function closeMenu() {
    if (!details.current?.open) return
    details.current.open = false
    trigger.current?.focus()
  }

  async function act(kind: Kind, locked: boolean) {
    const hash = pictures[kind].hash
    const message = locked
      ? 'Child abuse image: preserve in locked storage and block uploads? Do not download, copy or forward. Report immediately to the NCMEC CyberTipline.'
      : 'Take down this picture and all exact copies and prevent reupload?'
    if (!hash || busy || !window.confirm(message)) return
    setBusy(true)
    setFeedback(undefined)
    try {
      await (await picturesApi()).takeDown(owner, kind, hash, locked)
      closeMenu()
      onAction?.()
      if (!onAction)
        setFeedback({
          text: kind === 'photo' ? 'Photo taken down.' : 'Banner taken down.',
        })
    } catch {
      setFeedback({
        text: 'Could not take down this picture. Try again.',
        error: true,
      })
    } finally {
      setBusy(false)
    }
  }

  if (!pictures.admin) return null
  const actions = available.length > 0 && (
    <>
      <div
        className={cn(
          'flex gap-2',
          menu ? 'flex-col items-stretch' : 'flex-wrap',
        )}
      >
        {available.map((kind) => (
          <button
            key={kind}
            type="button"
            className={smallButton}
            disabled={busy}
            onClick={() => void act(kind, false)}
          >
            Take down {kind}
          </button>
        ))}
        {available.map((kind) => (
          <button
            key={kind}
            type="button"
            className={smallButton}
            disabled={busy}
            onClick={() => void act(kind, true)}
          >
            Child abuse image ({kind})
          </button>
        ))}
      </div>
      <p className="mt-2 max-w-xl text-xs text-fg-muted">
        Child abuse image saves a locked copy and blocks uploads from the
        account. File the report yourself right away at the{' '}
        <a
          className={textLink}
          href="https://report.cybertip.org/"
          target="_blank"
          rel="noreferrer"
        >
          NCMEC CyberTipline
        </a>
        . Do not download, copy or forward the picture.
      </p>
    </>
  )
  return (
    <>
      {menu && actions ? (
        <details
          ref={details}
          className="sm:relative"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              closeMenu()
            }
          }}
          onBlur={(event) => {
            if (
              event.relatedTarget &&
              !event.currentTarget.contains(event.relatedTarget)
            )
              event.currentTarget.open = false
          }}
        >
          <summary
            ref={trigger}
            className={cn(smallButton, 'cursor-pointer list-none')}
          >
            Admin <ChevronDown aria-hidden="true" className="size-3.5" />
          </summary>
          <div className="absolute left-0 z-20 mt-2 w-64 max-w-full rounded-xl border border-line bg-surface p-3 shadow-lift sm:right-0 sm:left-auto sm:max-w-none">
            {actions}
          </div>
        </details>
      ) : (
        actions
      )}
      {feedback && (
        <p
          role={feedback.error ? 'alert' : 'status'}
          className={cn('text-sm', feedback.error && 'text-danger-text')}
        >
          {feedback.text}
        </p>
      )}
    </>
  )
}
