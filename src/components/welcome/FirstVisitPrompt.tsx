import { ArrowRight, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { lockBodyScroll } from '@/lib/scrollLock'
import { Link, useRoute } from '@/router/Router'
import { cn } from '../ui'

const SEEN_KEY = 'agentlemon.firstVisit.seen'
const INTRO_MS = 4000
type Stage = 'center' | 'side' | 'mini'

function alreadySeen(): boolean {
  try {
    return globalThis.localStorage?.getItem(SEEN_KEY) === '1'
  } catch {
    return true
  }
}

function markSeen() {
  try {
    globalThis.localStorage?.setItem(SEEN_KEY, '1')
  } catch {
    /* Storage can be disabled. It then shows once per page load. */
  }
}

export function FirstVisitPrompt() {
  const { route } = useRoute()
  const skipped = route.name === 'academy' || route.name === 'connect'
  const [stage, setStage] = useState<Stage | null>(null)
  const prompt = useRef<HTMLDivElement>(null)
  const centered = stage === 'center'
  const mini = stage === 'mini'

  useEffect(() => {
    if (!stage && !skipped && !alreadySeen()) setStage('center')
    if (stage !== 'center') return
    // Count dismissal, including the automatic move, so a test-account reset
    // that reloads the page before dismissal never consumes the welcome.
    if (skipped) return dismiss()
    const previous = document.activeElement
    const panel = prompt.current
    const unlock = lockBodyScroll()
    panel?.focus({ preventScroll: true })
    const timer = window.setTimeout(() => {
      markSeen()
      setStage('side')
    }, INTRO_MS)
    return () => {
      window.clearTimeout(timer)
      unlock()
      // Leave focus on a link or button the visitor has already tabbed to.
      if (document.activeElement === panel && previous instanceof HTMLElement)
        previous.focus({ preventScroll: true })
    }
  }, [stage, skipped])

  // Once it sits in a corner, add room under the page so the last footer
  // links can be scrolled clear of it.
  const docked = !skipped && (stage === 'side' || stage === 'mini')
  useEffect(() => {
    if (!docked) return
    const { style } = document.body
    style.paddingBottom = '5rem'
    return () => {
      style.paddingBottom = ''
    }
  }, [docked])

  function dismiss() {
    markSeen()
    setStage('mini')
  }

  function minimize() {
    dismiss()
    prompt.current?.querySelector('a')?.focus({ preventScroll: true })
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && !mini) {
      event.stopPropagation()
      minimize()
      return
    }
    if (!centered || event.key !== 'Tab') return
    const link = event.currentTarget.querySelector('a')
    const close = event.currentTarget.querySelector('button')
    if (event.shiftKey && event.target !== close) {
      event.preventDefault()
      close?.focus()
    } else if (!event.shiftKey && event.target === close) {
      event.preventDefault()
      link?.focus()
    }
  }

  if (skipped || !stage) return null

  return createPortal(
    <>
      {centered && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-50 bg-surface-2/65 backdrop-blur-[2px]"
          onClick={minimize}
        />
      )}
      <div
        ref={prompt}
        role={centered ? 'dialog' : undefined}
        aria-modal={centered || undefined}
        aria-label={centered ? 'Confused? Try Agent Lemon Academy' : undefined}
        tabIndex={centered ? -1 : undefined}
        onKeyDown={onKeyDown}
        className={cn(
          'fixed text-fg leading-[1.1] tracking-[-0.02em] outline-none motion-safe:transition-[right,bottom,translate] motion-safe:duration-500 motion-safe:ease-out',
          centered
            ? 'right-1/2 bottom-1/2 z-50 w-[295px] max-w-[calc(100%-2rem)] translate-x-1/2 translate-y-[calc(50%+22px)] text-center md:w-[350px]'
            : 'right-4 bottom-[calc(5.125rem+env(safe-area-inset-bottom))] z-30 w-max max-w-[calc(100%-3rem)] md:right-7 md:bottom-8',
          // Leave room for the desktop Enterprise Beta notice.
          !centered &&
            route.name === 'enterprise' &&
            'md:right-[calc(100%-3.5rem)] md:translate-x-full',
          !mini && 'border border-line bg-surface',
        )}
      >
        <Link
          to="/academy"
          aria-label={mini ? 'Open Agent Lemon Academy' : undefined}
          onClick={dismiss}
          className={cn(
            'block focus-visible:outline-offset-4',
            !mini &&
              'shadow-[4px_4px_var(--lm-lemon),5px_5px_var(--lm-border)] hover:underline',
            centered && 'px-3 pt-[59px] pb-[23px] md:pt-[72px] md:pb-[30px]',
            stage === 'side' &&
              'py-2.5 pr-11 pl-[47px] md:py-3 md:pr-[47px] md:pl-[55px]',
          )}
        >
          <img
            src="/professor-lemon.svg"
            alt=""
            width="128"
            height="128"
            className={cn(
              'h-auto',
              centered &&
                'absolute -top-[68px] left-1/2 w-[114px] -translate-x-1/2 md:-top-[74px] md:w-[131px]',
              stage === 'side' &&
                'absolute bottom-[3px] -left-6 w-[65px] -rotate-4 md:-left-[25px] md:w-[76px]',
              mini &&
                'w-[54px] drop-shadow-[0_0_2px_var(--lm-surface)] md:w-[62px]',
            )}
          />
          {!mini && (
            <>
              <strong
                className={cn(
                  'block tracking-[-0.045em]',
                  centered
                    ? 'mb-2 text-[32px] md:mb-[9px] md:text-[38px]'
                    : 'mb-[3px] text-[16px] md:mb-1 md:text-[18px]',
                )}
              >
                Confused?
              </strong>{' '}
              <span
                className={cn(
                  'inline-flex items-center gap-1 font-semibold',
                  centered
                    ? 'bg-accent px-3.5 py-2.5 text-[15px] text-accent-ink md:text-[17px]'
                    : 'text-[13px] md:text-[14px]',
                )}
              >
                Try Agent Lemon Academy
                {centered && (
                  <ArrowRight
                    aria-hidden="true"
                    className="size-[18px] shrink-0"
                  />
                )}
              </span>
            </>
          )}
        </Link>
        {!mini && (
          <button
            type="button"
            onClick={minimize}
            aria-label="Minimize Academy prompt"
            className={cn(
              'absolute right-0 grid size-11 cursor-pointer place-items-center hover:bg-surface-2',
              centered ? 'top-0' : 'top-1/2 -translate-y-1/2',
            )}
          >
            <X aria-hidden="true" className={centered ? 'size-5' : 'size-4'} />
          </button>
        )}
      </div>
    </>,
    document.body,
  )
}
