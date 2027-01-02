import { outsideReferrer, type AnalyticsPage } from './analyticsPage'

/**
 * Loads, feeds and stops Google Analytics. Nothing here runs before the
 * visitor chooses Allow: no script, no request, no cookie, not even a
 * "denied" signal. docs/ANALYTICS.md has the rules and the setup steps.
 */
type AnalyticsWindow = {
  dataLayer?: unknown[]
  [flag: `ga-disable-${string}`]: boolean | undefined
}

const LIVE_HOSTS = ['agentlemon.dev', 'agentlemon.web.app']
const LOCAL_HOSTS = ['localhost', '127.0.0.1']

/** The id to use on this address, or null when Analytics is off entirely. */
export function measurementId(
  raw: string | undefined,
  hostname: string,
  emulator: boolean,
): string | null {
  const id = raw?.trim() ?? ''
  if (!/^G-[A-Z0-9]+$/.test(id)) return null
  const hosts = emulator ? LOCAL_HOSTS : LIVE_HOSTS
  return hosts.includes(hostname) ? id : null
}

/** Null until the owner's id is in `.env.production`: then nothing is asked. */
export const ANALYTICS_ID: string | null =
  import.meta.env?.VITE_PRACTICE === '1' || typeof window === 'undefined'
    ? null
    : measurementId(
        import.meta.env?.VITE_GA_MEASUREMENT_ID,
        window.location.hostname,
        import.meta.env?.VITE_FIREBASE_EMULATOR === '1',
      )

let started = false
let lastLocation = ''

const analyticsWindow = () => window as unknown as AnalyticsWindow

// Google reads the `arguments` object itself and ignores a plain array.
const gtag = function () {
  // eslint-disable-next-line prefer-rest-params
  ;(analyticsWindow().dataLayer ??= []).push(arguments)
} as (...command: unknown[]) => void

/** Counts one page. The first call after Allow is what loads Google's script. */
export function sendPage(id: string, page: AnalyticsPage): void {
  analyticsWindow()[`ga-disable-${id}`] = false
  const page_location = window.location.origin + page.path
  // React runs effects twice in development; a query change is not a new page.
  if (page_location === lastLocation) return
  const safe = {
    page_location,
    page_title: page.title,
    page_referrer:
      lastLocation ||
      outsideReferrer(document.referrer, window.location.origin),
  }
  lastLocation = page_location

  if (started) {
    gtag('set', safe)
    gtag('event', 'page_view')
    return
  }
  started = true
  gtag('consent', 'default', {
    analytics_storage: 'granted', // True by now: they chose Allow.
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  })
  // Set, not passed with one event, so Google's automatic events use them too.
  gtag('set', safe)
  gtag('js', new Date())
  gtag('config', id, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
  })
  gtag('event', 'page_view')
  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtag/js?id=${id}`
  document.head.appendChild(script)
}

/** For pages that are never counted. Google's script checks this flag. */
export function pauseAnalytics(id: string): void {
  analyticsWindow()[`ga-disable-${id}`] = true
}

/** No thanks, or no answer: stop first, then remove what Google stored. */
export function stopAnalytics(id: string): void {
  pauseAnalytics(id)
  lastLocation = ''
  clearAnalyticsCookies()
}

export function clearAnalyticsCookies(): void {
  const host = window.location.hostname
  for (const pair of document.cookie.split(';')) {
    const name = pair.split('=')[0].trim()
    if (name !== '_ga' && !name.startsWith('_ga_')) continue
    for (const domain of ['', `; domain=${host}`, `; domain=.${host}`])
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`
  }
}
