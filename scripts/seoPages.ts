// The pure parts of the search build (README section 4, 2026-12-22): which
// items get a pre-built page, what a page's HTML says, and the sitemap. No
// file or network access, so tests run it directly. Every item keeps its own
// page address (`/skills/<id>`, `/agents/<id>`) and looks exactly as before;
// the build only gives that address real HTML, a search title and description,
// and a canonical tag.
import {
  displayAuthorHandle,
  displayAuthorName,
} from '../src/lib/authorBranding'
import { skillTitle } from '../src/lib/itemTitle'
import { pageUrl, seoKey, SITE_URL } from '../src/lib/seoNames'
import type { PageKind, SeoNames } from '../src/lib/seoNames'
import { markdownBlocks, plainLine } from '../src/lib/seoPage'
import type { SeoPageData } from '../src/lib/seoPage'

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

export interface PublicCouncilItem {
  id: string
  name: string
  version: string
  description: string
  author: Author
  tags?: string[]
  members?: {
    ref: { kind: string; id: string }
    role: string
    order: number
  }[]
  stats?: { updated_at?: string }
}

export interface BuildInput {
  councils?: readonly PublicCouncilItem[]
  /** A council's coordination instructions, or '' when its file is missing. */
  councilText?(council: PublicCouncilItem): string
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
 * One page for every public skill, agent and council that is Verified. Its search name
 * is used when it has one, and the author's own name and description until
 * then. Private, friends-only, pending and unverified items never reach this
 * function's output, because it only reads the public export and the
 * Verified list.
 */
export function buildPages(input: BuildInput): SeoPageData[] {
  const pages: SeoPageData[] = []
  const base = (
    kind: PageKind,
    item: PublicAgentItem | PublicSkillItem | PublicCouncilItem,
    name: string,
  ): Omit<SeoPageData, 'blocks' | 'checks' | 'tools'> | null => {
    if (!input.verified.has(seoKey(kind, item.id))) return null
    const searchName =
      kind === 'council' ? undefined : input.names[kind][item.id]
    const summary = clip(plainLine(item.description), 600)
    return {
      kind,
      id: item.id,
      searchTitle: searchName?.title ?? name,
      searchDescription: searchName?.description ?? clip(summary, 155),
      name,
      summary,
      authorName: displayAuthorName(item.author),
      authorHandle: displayAuthorHandle(item.author.handle),
      version: item.version,
      updated: item.stats?.updated_at ?? '',
      tags: (item.tags ?? []).slice(0, 8),
    }
  }
  for (const agent of input.agents) {
    const head = base('agent', agent, agent.name)
    if (!head) continue
    pages.push({
      ...head,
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
    const head = base('skill', skill, skillTitle(skill))
    if (!head) continue
    pages.push({
      ...head,
      blocks: markdownBlocks(input.skillText(skill)),
      checks: [],
      tools: [],
    })
  }
  // A member is shown by its own name when it is in this export, and by its
  // address otherwise.
  const memberNames = new Map<string, string>([
    ...input.agents.map((a) => [`agent:${a.id}`, a.name] as const),
    ...input.skills.map((k) => [`skill:${k.id}`, skillTitle(k)] as const),
  ])
  for (const council of input.councils ?? []) {
    const head = base('council', council, council.name)
    if (!head) continue
    pages.push({
      ...head,
      blocks: markdownBlocks(input.councilText?.(council) ?? ''),
      checks: [],
      tools: [],
      members: [...(council.members ?? [])]
        .sort((a, b) => a.order - b.order)
        .map(({ ref, role }) => {
          const name = memberNames.get(`${ref.kind}:${ref.id}`) ?? ref.id
          return `${plainLine(role)}: ${name}`
        }),
    })
  }
  return pages
}

/** Pages every visitor can open that belong in a sitemap. */
export const STATIC_SITEMAP_PATHS = [
  '/',
  '/agents',
  '/skills',
  '/councils',
  '/academy',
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
      loc: pageUrl(page.kind, page.id),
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
  bodyHtml: string
}

/** JSON inside a script tag: `<` is escaped so the data can never close the tag. */
const safeJson = (value: unknown) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028|\u2029/g, '')

/** Turns the built index.html into one page: tags in the head, text in #root. */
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
  const html = template
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${xml(title)}</title>`)
    .replace(
      /<meta name="description"[^>]*\/?>/,
      `<meta name="description" content="${xml(input.description)}" />`,
    )
    .replace('</head>', `    ${head}\n  </head>`)
  const root = '<div id="root"></div>'
  if (!html.includes(root)) throw new Error('index.html has no empty #root')
  return html.replace(root, `<div id="root">${input.bodyHtml}</div>`)
}

/**
 * Structured data that matches what the card shows: the author's own name and
 * description, and the search name as an alternate name, because the card
 * shows it as a line under the author's name (Google asks that markup
 * describe only what a reader can see).
 */
export function itemJsonLd(page: SeoPageData): object[] {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: page.name,
      ...(page.searchTitle !== page.name
        ? { alternateName: page.searchTitle }
        : {}),
      description: page.summary,
      url: pageUrl(page.kind, page.id),
      ...(page.updated ? { dateModified: page.updated } : {}),
      author: { '@type': 'Person', name: page.authorName },
      isPartOf: { '@type': 'WebSite', name: 'AgentLemon', url: `${SITE_URL}/` },
    },
  ]
}
