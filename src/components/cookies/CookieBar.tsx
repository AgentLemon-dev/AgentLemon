import { X } from 'lucide-react'
import { useState } from 'react'
import { cn, primaryButtonClass } from '@/components/ui'
import { ANALYTICS_ID } from '@/lib/analytics'
import {
  canRemember,
  saveCookieChoice,
  useCookieChoice,
  type CookieChoice,
} from '@/lib/cookieChoice'
import { Link, useRoute } from '@/router/Router'

/**
 * Asks once, on the first page, before anything from Google loads. It sits in
 * the page under the top bar and pushes the page down, so it covers nothing:
 * the phone tabs, the Academy prompt and the Enterprise notice already use the
 * bottom of the screen. It is not a dialog and takes no focus. Allow is the
 * only yes; the X saves the same answer as "No thanks" (owner, 2026-12-30).
 */
export function CookieBar() {
  const { route } = useRoute()
  const choice = useCookieChoice()
  const [remembers] = useState(() => canRemember())
  if (!ANALYTICS_ID || choice || !remembers || route.name === 'connect')
    return null

  function answer(next: CookieChoice) {
    saveCookieChoice(next)
    // The pressed button is about to go; hand keyboard focus to the page.
    document
      .querySelector<HTMLElement>('main h1')
      ?.focus({ preventScroll: true })
  }

  return (
    <section
      aria-label="Cookie choices"
      data-cookie-bar=""
      data-nosnippet=""
      className="mx-auto mt-3 w-full max-w-7xl px-4 sm:px-6"
    >
      <div className="relative flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 md:flex-row md:items-center md:gap-4 md:pl-6">
        <p className="pr-12 text-sm text-fg md:flex-1 md:pr-0">
          Cookies help us see what’s working and make AgentLemon better.{' '}
          <Link
            to="/privacy"
            className="font-medium text-accent-fg underline underline-offset-2"
          >
            Privacy Policy
          </Link>
        </p>
        <button
          type="button"
          className={cn(primaryButtonClass, 'w-full md:w-40 md:shrink-0')}
          onClick={() => answer('allow')}
        >
          Allow
        </button>
        <button
          type="button"
          aria-label="No thanks"
          title="No thanks"
          className="absolute top-2 right-2 inline-flex size-11 cursor-pointer items-center justify-center rounded-full hover:bg-surface-2 md:static md:shrink-0"
          onClick={() => answer('deny')}
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      </div>
    </section>
  )
}
