// Runs after `vite build`. Writes, into dist/, the files search engines read
// (README section 4, 2026-12-22): one page per Verified public skill, agent and
// council at its own address, the Academy page, and sitemap.xml. The pages hold their text in the HTML, so
// Google does not need to run the app to read them. Everything comes from the
// public files the export just wrote, so it can only hold what is already public.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// This file is outside tsconfig's include, so tsx compiles its JSX the classic way.
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AcademyFaq } from '../src/components/academy/AcademyFaq'
import {
  LegalDocument,
  LEGAL_TITLES,
  type LegalKind,
} from '../src/components/legal/LegalDocument'
import { ItemPrerender } from '../src/components/seo/Prerender'
import { academyFaqJsonLd } from '../src/lib/academyFaq'
import { legalNotReadyForDeploy } from '../src/lib/legal'
import { readSeoNames } from '../src/lib/seoNames'
import { pageUrl, SITE_URL } from '../src/lib/seoNames'
import { buildPages, itemJsonLd, renderPage, renderSitemap } from './seoPages'
import type {
  PublicAgentItem,
  PublicCouncilItem,
  PublicSkillItem,
} from './seoPages'

void React
const root = fileURLToPath(new URL('..', import.meta.url))
const dist = resolve(root, process.env.SEO_DIST_DIR ?? 'dist')
const pub = resolve(root, process.env.SEO_PUBLIC_DIR ?? 'public')

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

async function write(path: string, text: string) {
  await mkdir(resolve(path, '..'), { recursive: true })
  await writeFile(path, text)
}

/** The Academy's text, hidden, so a crawler that does not run the app still reads it. */
const AcademyPrerender = () => (
  <main id="seo-prerender" className="sr-only">
    <h1>AI made simple: what an AI agent and an AI skill are</h1>
    <AcademyFaq />
  </main>
)

async function main() {
  const notReady = legalNotReadyForDeploy(process.env)
  if (notReady) throw new Error(notReady)
  const template = await readFile(resolve(dist, 'index.html'), 'utf8')
  const agents = await readJson<PublicAgentItem[]>(
    resolve(pub, 'catalog.json'),
    [],
  )
  const skillIndex = await readJson<{ skills: PublicSkillItem[] }>(
    resolve(pub, 'skills.json'),
    { skills: [] },
  )
  const verification = await readJson<{ v?: string[] }>(
    resolve(pub, 'verification.json'),
    {},
  )
  const names = readSeoNames(
    await readJson<unknown>(resolve(pub, 'seo-names.json'), {}),
  )

  // The SKILL.md of each Verified skill, read once.
  const texts = new Map<string, string>()
  for (const skill of skillIndex.skills) {
    if (!(verification.v ?? []).includes(`skill_${skill.id}`)) continue
    const file = await readJson<{
      files?: { path: string; content: string }[]
    }>(
      resolve(
        pub,
        'skills',
        encodeURIComponent(skill.id),
        `${encodeURIComponent(skill.version)}.json`,
      ),
      {},
    )
    texts.set(
      skill.id,
      file.files?.find((f) => f.path === 'SKILL.md')?.content ?? '',
    )
  }

  const councilIndex = await readJson<{ councils: PublicCouncilItem[] }>(
    resolve(pub, 'councils.json'),
    { councils: [] },
  )
  // The coordination instructions of each Verified council, read once.
  const councilTexts = new Map<string, string>()
  for (const council of councilIndex.councils) {
    if (!(verification.v ?? []).includes(`council_${council.id}`)) continue
    const file = await readJson<{ instructions?: string }>(
      resolve(
        pub,
        'councils',
        encodeURIComponent(council.id),
        `${encodeURIComponent(council.version)}.json`,
      ),
      {},
    )
    councilTexts.set(council.id, file.instructions ?? '')
  }

  const pages = buildPages({
    councils: councilIndex.councils,
    councilText: (council) => councilTexts.get(council.id) ?? '',
    agents,
    skills: skillIndex.skills,
    skillText: (skill) => texts.get(skill.id) ?? '',
    verified: new Set(verification.v ?? []),
    names,
  })

  // Each item keeps its own address and gets real HTML there. A file at
  // skills/<id>/index.html sits beside that skill's version files.
  for (const page of pages) {
    const dir = resolve(dist, `${page.kind}s`, page.id)
    await write(
      resolve(dir, 'index.html'),
      renderPage(template, {
        title: page.searchTitle,
        description: page.searchDescription,
        canonical: pageUrl(page.kind, page.id),
        jsonLd: itemJsonLd(page),
        bodyHtml: renderToStaticMarkup(<ItemPrerender data={page} />),
      }),
    )
  }

  await write(
    resolve(dist, 'academy', 'index.html'),
    renderPage(template, {
      title: 'What Is an AI Skill? AI Agent and Skills Registry',
      description:
        'What is an AI agent? What is an AI skill? Learn in plain words what an AI agent registry and an AI skills registry are, then connect one to your AI in minutes.',
      canonical: `${SITE_URL}/academy`,
      jsonLd: [academyFaqJsonLd()],
      bodyHtml: renderToStaticMarkup(<AcademyPrerender />),
    }),
  )

  // The Terms and Privacy pages: their text is in the HTML too.
  for (const kind of ['terms', 'privacy'] as LegalKind[]) {
    await write(
      resolve(dist, kind, 'index.html'),
      renderPage(template, {
        title: `${LEGAL_TITLES[kind]} · AgentLemon`,
        description: `The AgentLemon ${LEGAL_TITLES[kind]}.`,
        canonical: `${SITE_URL}/${kind}`,
        jsonLd: [],
        bodyHtml: renderToStaticMarkup(
          <main id="seo-prerender" className="sr-only">
            <h1>{LEGAL_TITLES[kind]}</h1>
            <LegalDocument kind={kind} />
          </main>,
        ),
      }),
    )
  }

  await write(resolve(dist, 'sitemap.xml'), renderSitemap(pages))
  console.log(`Search build: ${pages.length} item pages, sitemap written`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
