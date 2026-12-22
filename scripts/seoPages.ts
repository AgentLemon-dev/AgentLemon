// The pure parts of the search build (README section 4, 2026-12-22): which
// items get a page, what each page says, the sitemap, and how a page's HTML
// head is written. No file or network access, so tests run it directly.
import {
  displayAuthorHandle,
  displayAuthorName,
} from '../src/lib/authorBranding'
import { seoKey, seoUrl, SITE_URL } from '../src/lib/seoNames'
import type { SeoKind, SeoNames } from '../src/lib/seoNames'
import { markdownBlocks, plainLine } from '../src/lib/seoPage'
import type { SeoListEntry, SeoPageData } from '../src/lib/seoPage'

interface Author {
  uid: string
  name: string
  handle: string
}
export interface PublicAgentItem {
  id: string
  name: string
  version: string
  description: string
  author: Author
  tags?: string[]
  tools_required?: { name: string }[]
  prompt_blueprint?: { instructions?: string[]; verification_rules?: string[] }
  stats?: { updated_at?: string }
}
export interface PublicSkillItem {
  id: string
  name: string
  version: string
  description: string
  title?: string
  author: Author
  tags?: string[]
  stats?: { updated_at?: string }
}

export interface BuildInput {
  agents: readonly PublicAgentItem[]
  skills: readonly PublicSkillItem[]
  /** SKILL.md text for a skill, or '' when its file is missing. */
  skillText(skill: PublicSkillItem): string
  /** Keys such as `skill_pdf-forms` that passed review. */
  verified: ReadonlySet<string>
  names: SeoNames
}

const clip = (text: string, size: number) =>
  text.length > size ? `${text.slice(0, size - 1).trimEnd()}…` : text

/**
 * One page for every public skill and agent that is Verified and has a search
 * name. Private, friends-only, pending and unverified items never reach this
 * function's output, because it only reads the public export and the Verified list.
 */
export function buildPages(input: BuildInput): {
  pages: SeoPageData[]
  list: SeoListEntry[]
} {
  const pages: SeoPageData[] = []
  const slugs = new Set<string>()
  const add = (page: SeoPageData) => {
    // Two items never share an address: the first one keeps it.
    if (slugs.has(page.slug)) return
    slugs.add(page.slug)
    pages.push(page)
  }
  const base = (
    kind: SeoKind,
    item: PublicAgentItem | PublicSkillItem,
  ): Omit<SeoPageData, 'blocks' | 'checks' | 'tools' | 'name'> | null => {
    const entry = input.names[kind][item.id]
    if (!entry || !input.verified.has(seoKey(kind, item.id))) return null
    return {
      kind,
      id: item.id,
      slug: entry.slug,
      title: entry.title,
      description: entry.description,
      summary: clip(plainLine(item.description), 600),
      authorName: displayAuthorName(item.author),
      authorHandle: displayAuthorHandle(item.author.handle),
      version: item.version,
      updated: item.stats?.updated_at ?? '',
      tags: (item.tags ?? []).slice(0, 8),
    }
  }
  for (const agent of input.agents) {
    const head = base('agent', agent)
    if (!head) continue
    add({
      ...head,
      name: agent.name,
      blocks: (agent.prompt_blueprint?.instructions ?? [])
        .slice(0, 8)
        .map((text) => ({ t: 'li' as const, text: clip(plainLine(text), 300) }))
        .filter((block) => block.text),
      checks: (agent.prompt_blueprint?.verification_rules ?? [])
        .slice(0, 6)
        .map((text) => clip(plainLine(text), 300))
        .filter(Boolean),
      tools: (agent.tools_required ?? []).map((tool) => tool.name).slice(0, 8),
    })
  }
  for (const skill of input.skills) {
    const head = base('skill', skill)
    if (!head) continue
    add({
      ...head,
      name: skill.title?.trim() || skill.name,
      blocks: markdownBlocks(input.skillText(skill)),
      checks: [],
      tools: [],
    })
  }
  pages.sort((a, b) => a.title.localeCompare(b.title, 'en'))
  return {
    pages,
    list: pages.map(({ kind, slug, title, description }) => ({
      kind,
      slug,
      title,
      description,
    })),
  }
}

/** Pages every visitor can open that belong in a sitemap. */
export const STATIC_SITEMAP_PATHS = [
  '/',
  '/agents',
  '/skills',
  '/councils',
  '/academy/',
  '/ai/',
  '/about',
  '/enterprise',
] as const

const xml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

export function renderSitemap(pages: readonly SeoPageData[]): string {
  const urls = [
    ...STATIC_SITEMAP_PATHS.map((path) => ({
      loc: `${SITE_URL}${path}`,
      lastmod: '',
    })),
    ...pages.map((page) => ({
      loc: seoUrl(page.slug),
      lastmod: /^\d{4}-\d{2}-\d{2}/.test(page.updated)
        ? page.updated.slice(0, 10)
        : '',
    })),
  ]
  // A sitemap file may hold 50,000 addresses. Stop and say so before then.
  if (urls.length > 50_000)
    throw new Error('The sitemap has more than 50,000 addresses; split it')
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls
      .map(
        (u) =>
          `  <url><loc>${xml(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`,
      )
      .join('\n') +
    '\n</urlset>\n'
  )
}

export interface HeadInput {
  title: string
  description: string
  canonical: string
  jsonLd: readonly object[]
  /** Data the page reads when the app starts, written outside #root. */
  data?: unknown
  bodyHtml: string
}

/** JSON inside a script tag: `<` is escaped so the data can never close the tag. */
const safeJson = (value: unknown) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028|\u2029/g, '')

/** Turns the built index.html into one search page: tags in the head, text in #root. */
export function renderPage(template: string, input: HeadInput): string {
  const title = `${input.title} · AgentLemon`
  const head = [
    `<link rel="canonical" href="${xml(input.canonical)}" />`,
    `<meta property="og:site_name" content="AgentLemon" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${xml(title)}" />`,
    `<meta property="og:description" content="${xml(input.description)}" />`,
    `<meta property="og:url" content="${xml(input.canonical)}" />`,
    `<meta name="twitter:card" content="summary" />`,
    ...input.jsonLd.map(
      (ld) => `<script type="application/ld+json">${safeJson(ld)}</script>`,
    ),
  ].join('\n    ')
  let html = template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${xml(title)}</title>`)
    .replace(
      /<meta name="description"[^>]*\/?>/,
      `<meta name="description" content="${xml(input.description)}" />`,
    )
    .replace('</head>', `    ${head}\n  </head>`)
  const root = '<div id="root"></div>'
  if (!html.includes(root)) throw new Error('index.html has no empty #root')
  html = html.replace(
    root,
    `<div id="root">${input.bodyHtml}</div>${
      input.data === undefined
        ? ''
        : `\n    <script type="application/json" id="seo-data">${safeJson(input.data)}</script>`
    }`,
  )
  return html
}

export function itemJsonLd(page: SeoPageData): object[] {
  const url = seoUrl(page.slug)
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: page.title,
      description: page.description,
      url,
      ...(page.updated ? { dateModified: page.updated } : {}),
      author: { '@type': 'Person', name: page.authorName },
      isPartOf: { '@type': 'WebSite', name: 'AgentLemon', url: `${SITE_URL}/` },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'AgentLemon',
          item: `${SITE_URL}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Free AI skills and agents',
          item: `${SITE_URL}/ai/`,
        },
        { '@type': 'ListItem', position: 3, name: page.title, item: url },
      ],
    },
  ]
}
