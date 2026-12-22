// What a search page (/ai/<slug>/) shows, as plain data. The build writes it
// into the page's HTML and into data.json, and the site reads the same shape,
// so the text Google sees is the text a visitor sees. Pure code.
import type { SeoKind } from './seoNames'

export interface SeoBlock {
  t: 'h' | 'p' | 'li'
  text: string
}

export interface SeoPageData {
  kind: SeoKind
  id: string
  slug: string
  /** The search name, shown as the page's h1. */
  title: string
  /** The search description, shown as the lead and used as the meta description. */
  description: string
  /** The author's own name for the item, always shown. */
  name: string
  /** The author's own description. */
  summary: string
  authorName: string
  authorHandle: string
  version: string
  updated: string
  tags: string[]
  /** An excerpt of what the item says, as readable blocks. */
  blocks: SeoBlock[]
  /** Agents: what it checks before it answers. */
  checks: string[]
  /** Agents: tools it expects. */
  tools: string[]
}

export interface SeoListEntry {
  kind: SeoKind
  slug: string
  title: string
  description: string
}

const clip = (text: string, size: number) =>
  text.length > size ? `${text.slice(0, size - 1).trimEnd()}…` : text

/** Light markdown clean-up: no code, no tables, links reduced to their text. */
export function plainLine(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The first part of a SKILL.md as headings, paragraphs and list items. Code
 * blocks and tables are skipped, and the excerpt stops at `maxChars`, so a
 * long skill shows its start and leaves the rest to its full page.
 */
export function markdownBlocks(markdown: string, maxChars = 1800): SeoBlock[] {
  const body = markdown.replace(/^---[\s\S]*?---\s*/, '')
  const blocks: SeoBlock[] = []
  let used = 0
  let inCode = false
  let paragraph: string[] = []
  const flush = () => {
    const text = plainLine(paragraph.join(' '))
    paragraph = []
    if (text.length > 1) push({ t: 'p', text })
  }
  const push = (block: SeoBlock) => {
    if (used >= maxChars) return
    const text = clip(block.text, 400)
    blocks.push({ ...block, text })
    used += text.length
  }
  for (const raw of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(raw)) {
      flush()
      inCode = !inCode
      continue
    }
    if (inCode || /^\s*\|/.test(raw)) continue
    const heading = /^#{1,6}\s+(.*)$/.exec(raw)
    if (heading) {
      flush()
      const text = plainLine(heading[1])
      if (text) push({ t: 'h', text })
      continue
    }
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(raw)
    if (item) {
      flush()
      const text = plainLine(item[1])
      if (text) push({ t: 'li', text })
      continue
    }
    if (!raw.trim()) flush()
    else paragraph.push(raw)
  }
  flush()
  // A page that ends on a heading with nothing under it reads as cut off.
  while (blocks.length && blocks[blocks.length - 1].t === 'h') blocks.pop()
  return blocks
}

/** The meta description Google may show: the search description, or the author's. */
export function pageDescription(data: Pick<SeoPageData, 'description'>) {
  return data.description
}

export const kindWord = (kind: SeoKind) =>
  kind === 'skill' ? 'AI skill' : 'AI agent'
