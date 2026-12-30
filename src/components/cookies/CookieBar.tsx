import { useState } from 'react'
import { ANALYTICS_ID } from '@/lib/analytics'
import {
  canRemember,
  saveCookieChoice,
  useCookieChoice,
  type CookieChoice,
} from '@/lib/cookieChoice'
import { useRoute } from '@/router/Router'
import { CookieButtons, CookieQuestion } from './CookieAnswer'

/**
 * Asks once, on the first page, before anything from Google loads. It sits in
 * the page under the top bar and pushes the page down, so it covers nothing:
 * the phone tabs, the Academy prompt and the Enterprise notice already use the
 * bottom of the screen. It is not a dialog, takes no focus, and closing it
 * without an answer is not possible, so nothing can be mistaken for a yes.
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
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 md:flex-row md:items-center md:justify-between md:gap-6 md:px-6">
        <CookieQuestion />
        <CookieButtons onAnswer={answer} className="md:w-72 md:shrink-0" />
      </div>
    </section>
  )
}
