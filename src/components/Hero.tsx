import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { Link } from '@/router/Router'
import type { HelixRefs, HelixStage } from './home/HelixScene'
import { homeWrap } from './home/HomeSection'
import { ArrowIcon, cn, primaryButtonClass, secondaryButtonClass } from './ui'

// The demo form reaches Firestore, so it is fetched only when "Get a demo" is
// pressed. A visitor who never presses it loads no Firebase code (README 7.2).
const RequestDemo = lazy(() => import('./RequestDemo'))

// The helix canvas is its own small chunk, so other pages never load it and
// the hero text paints first.
const HelixScene = lazy(() => import('./home/HelixScene'))

const heroButton =
  'h-12 px-[26px] text-[15px] min-[1600px]:px-[1.625rem] min-[1600px]:text-[0.9375rem]'

/**
 * The first screen of the home page: a two-column grid, the text on the left
 * (6fr) and an empty slot on the right (5fr, 520px tall) where the helix
 * strand winds. Left aligned on every width. On a phone the slot is hidden and
 * the strand sits faintly behind the text. The helix canvas fills the whole
 * section behind the text and never takes the pointer.
 */
export function Hero({ helixStage }: { helixStage?: HelixStage }) {
  const demoButton = useRef<HTMLButtonElement>(null)
  const [demo, setDemo] = useState<'closed' | 'open' | 'dismissed'>('closed')
  const section = useRef<HTMLElement>(null)
  const heroText = useRef<HTMLDivElement>(null)
  const heroSlot = useRef<HTMLDivElement>(null)
  const cta = useRef<HTMLDivElement>(null)
  const refs = useMemo<HelixRefs>(
    () => ({ section, heroText, heroSlot, cta }),
    [],
  )

  return (
    <section
      ref={section}
      aria-labelledby="home-hero-title"
      className="relative overflow-hidden"
    >
      <Suspense fallback={null}>
        <HelixScene refs={refs} stage={helixStage} />
      </Suspense>

      <div
        className={cn(
          homeWrap,
          'relative z-10 pt-14 pb-[72px] min-[761px]:pt-24 min-[1600px]:pb-18',
        )}
      >
        <div className="grid grid-cols-1 items-center gap-8 min-[761px]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
          <div ref={heroText} className="flex flex-col items-start gap-6">
            <p className="eyebrow text-accent-fg">
              Open source · Works with AI tools you already use
            </p>

            <h1
              id="home-hero-title"
              className="text-[64px] leading-[0.95] font-semibold tracking-[-0.02em] min-[761px]:text-[clamp(64px,9.4vw,112px)] min-[1600px]:text-[7rem]"
            >
              Achieve <span className="text-accent-fg">More.</span>
            </h1>

            <p className="max-w-[30em] text-[18px] leading-[1.55] text-pretty text-fg-muted min-[1600px]:text-[1.125rem]">
              Discover, download, and share AI tools that help you complete
              everyday tasks, save time, and work smarter. No coding or AI
              expertise required.
            </p>

            <div ref={cta} className="flex flex-wrap gap-2 pt-2">
              <Link to="/studio" className={cn(primaryButtonClass, heroButton)}>
                Start building
                <ArrowIcon />
              </Link>
              <button
                ref={demoButton}
                type="button"
                className={cn(secondaryButtonClass, heroButton)}
                onClick={() => setDemo('open')}
              >
                Get a demo
              </button>
            </div>
          </div>

          <div
            ref={heroSlot}
            aria-hidden="true"
            className="hidden h-[520px] min-[761px]:block min-[1600px]:h-130"
          />
        </div>
      </div>

      {demo !== 'closed' && (
        <Suspense fallback={null}>
          <RequestDemo
            open={demo === 'open'}
            onClosed={() => {
              setDemo('dismissed')
              demoButton.current?.focus()
            }}
          />
        </Suspense>
      )}
    </section>
  )
}
