// Per-page search tags set in the browser: the canonical address and, for
// pages that need an account, "do not index". The home file index.html is
// served for every route, so it cannot hold a canonical of its own (it would
// point every page at the home page). Google renders the page, so it reads
// what is set here; the pre-built pages under /ai and /academy carry the same
// tags in their HTML. Pure part first, DOM part after.
import { SIGNED_IN_ROUTES } from '../router/routes'
import type { Route, RouteName } from '../router/routes'
import { SITE_URL } from './seoNames'

const NOT_FOR_SEARCH: readonly RouteName[] = [
  ...SIGNED_IN_ROUTES,
  'settings',
  'bug-report',
  'bug-reports',
  'demo-requests',
  'skill-upload',
  'not-found',
  'council-member',
]

/** Pages that are pre-built as folders, so their address ends in a slash. */
const FOLDER_ROUTES: readonly RouteName[] = ['academy', 'ai']

export function seoTagsFor(
  route: Route,
  pathname: string,
): { canonical: string | null; noindex: boolean } {
  if (NOT_FOR_SEARCH.includes(route.name))
    return { canonical: null, noindex: true }
  if (route.name === 'home')
    return { canonical: `${SITE_URL}/`, noindex: false }
  const trimmed = pathname.replace(/\/+$/, '')
  const path = FOLDER_ROUTES.includes(route.name) ? `${trimmed}/` : trimmed
  return { canonical: `${SITE_URL}${path}`, noindex: false }
}

function head(selector: string, create: () => HTMLElement): HTMLElement {
  let el = document.head.querySelector<HTMLElement>(selector)
  if (!el) {
    el = create()
    document.head.append(el)
  }
  return el
}

export function setCanonical(url: string | null) {
  const existing = document.head.querySelector('link[rel="canonical"]')
  if (!url) {
    existing?.remove()
    return
  }
  const link = (existing ??
    head('link[rel="canonical"]', () => {
      const l = document.createElement('link')
      l.rel = 'canonical'
      return l
    })) as HTMLLinkElement
  link.href = url
}

export function setNoindex(on: boolean) {
  const existing = document.head.querySelector('meta[name="robots"]')
  if (!on) {
    existing?.remove()
    return
  }
  const meta = (existing ??
    head('meta[name="robots"]', () => {
      const m = document.createElement('meta')
      m.name = 'robots'
      return m
    })) as HTMLMetaElement
  meta.content = 'noindex'
}

export function setDescription(text: string) {
  const meta = head('meta[name="description"]', () => {
    const m = document.createElement('meta')
    m.name = 'description'
    return m
  }) as HTMLMetaElement
  meta.content = text
}

export function applySeoTags(route: Route, pathname: string) {
  const { canonical, noindex } = seoTagsFor(route, pathname)
  setCanonical(canonical)
  setNoindex(noindex)
}

// ---------------------------------------------------------------------------
// The search names file, one small static file like verification.json.

import { readSeoNames, seoUrl } from './seoNames'
import type { SeoNames } from './seoNames'

let names: Promise<SeoNames | null> | undefined

export function loadSeoNames() {
  names ??= fetch('/seo-names.json')
    .then((response) => (response.ok ? response.json() : null))
    .then((data: unknown) => (data ? readSeoNames(data) : null))
    .catch(() => null)
  return names
}

/** A skill or agent page points search engines at its search page, if it has one. */
export async function canonicalForItem(kind: 'skill' | 'agent', id: string) {
  const all = await loadSeoNames()
  const slug = all?.[kind][id]?.slug
  return slug ? seoUrl(slug) : null
}
