import { useEffect, useState } from 'react'
import { PageHold } from '@/components/PageShell'
import { AiDirectoryView, SeoItemView } from '@/components/seo/SeoItemView'
import type { SeoListEntry, SeoPageData } from '@/lib/seoPage'
import { setCanonical, setDescription } from '@/lib/seoTags'
import { seoUrl, SITE_URL } from '@/lib/seoNames'
import { useRoute } from '@/router/Router'

/**
 * /ai/<slug>/ is one skill or agent under its search name, and /ai/ lists them
 * all. The build writes both into the page's HTML; this reads the same data
 * (embedded in the page, or from data.json when someone arrives from inside
 * the app) and shows the same text.
 */
function embedded<T>(slug: string): T | null {
  const el = document.getElementById('seo-data')
  if (!el?.textContent) return null
  try {
    const value = JSON.parse(el.textContent) as { slug?: string } | unknown[]
    if (!slug) return Array.isArray(value) ? (value as T) : null
    return !Array.isArray(value) && value.slug === slug ? (value as T) : null
  } catch {
    return null
  }
}

export default function SeoItemPage() {
  const { route } = useRoute()
  const slug = route.params.slug ?? ''
  const [data, setData] = useState<SeoPageData | SeoListEntry[] | null>(() =>
    embedded<SeoPageData | SeoListEntry[]>(slug),
  )
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    if (data) return
    let active = true
    const url = slug ? `/ai/${slug}/data.json` : '/ai/list.json'
    fetch(url)
      .then((response) => (response.ok ? response.json() : null))
      .then((value: SeoPageData | SeoListEntry[] | null) => {
        if (!active) return
        if (value) setData(value)
        else setMissing(true)
      })
      .catch(() => active && setMissing(true))
    return () => {
      active = false
    }
  }, [data, slug])

  useEffect(() => {
    if (!data) return
    if (Array.isArray(data)) {
      document.title = 'Free AI skills and agents · AgentLemon'
      setCanonical(`${SITE_URL}/ai/`)
      return
    }
    document.title = `${data.title} · AgentLemon`
    setDescription(data.description)
    setCanonical(seoUrl(data.slug))
  }, [data])

  if (missing)
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-12">
        <h1 className="text-3xl font-semibold">We could not find that page</h1>
        <p className="mt-4 text-fg-muted">
          It may have moved.{' '}
          <a href="/ai/" className="text-accent-fg underline">
            Browse free AI skills and agents
          </a>
          .
        </p>
      </main>
    )
  if (!data) return <PageHold />
  return Array.isArray(data) ? (
    <AiDirectoryView entries={data} />
  ) : (
    <SeoItemView data={data} />
  )
}
