// Per-page search tags set in the browser: the canonical address and, for
// pages that need an account, "do not index". The home file index.html is
// served for every route, so it cannot hold a canonical of its own (it would
// point every page at the home page). Google renders the page, so it reads
// what is set here; the pre-built item pages and the Academy carry the same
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

export function seoTagsFor(
  route: Route,
  pathname: string,
): { canonical: string | null; noindex: boolean } {
  if (NOT_FOR_SEARCH.includes(route.name))
    return { canonical: null, noindex: true }
  if (route.name === 'home')
    return { canonical: `${SITE_URL}/`, noindex: false }
  const path = pathname.replace(/\/+$/, '')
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

import { pageUrl, readSeoNames } from './seoNames'
import type { SeoKind, SeoNames } from './seoNames'

let names: Promise<SeoNames | null> | undefined

export function loadSeoNames() {
  names ??= fetch('/seo-names.json')
    .then((response) => (response.ok ? response.json() : null))
    .then((data: unknown) => (data ? readSeoNames(data) : null))
    .catch(() => null)
  return names
}

/**
 * An item's own page keeps the title and description search engines were
 * given in its HTML (the search name), and its canonical address, after the
 * app has loaded. Nothing on the page itself changes. Returns a cleanup.
 */
export function applyItemSeo(
  kind: SeoKind,
  id: string,
  ownTitle: string,
): () => void {
  let active = true
  const title = document.title
  const canonical =
    document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
      ?.href ?? null
  const description =
    document.head.querySelector<HTMLMetaElement>('meta[name="description"]')
      ?.content ?? null
  // A card opened over a list puts the list's tags back when it closes.
  const restore = () => {
    document.title = title
    setCanonical(canonical)
    if (description !== null) setDescription(description)
  }
  // The card's own address and name at once; the search name when it arrives.
  document.title = `${ownTitle} · AgentLemon`
  setCanonical(pageUrl(kind, id))
  void loadSeoNames().then((all) => {
    const entry = all?.[kind][id]
    if (!active || !entry) return
    document.title = `${entry.title} · AgentLemon`
    setDescription(entry.description)
  })
  return () => {
    active = false
    restore()
  }
}
