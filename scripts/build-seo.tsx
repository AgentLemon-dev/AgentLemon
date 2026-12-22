// Runs after `vite build`. Writes, into dist/, the files search engines read
// (README section 4, 2026-12-22): one static page per Verified, named public
// skill and agent at /ai/<slug>/, the list at /ai/, the Academy page with its
// text in the HTML, and sitemap.xml. The pages hold their text in the HTML, so
// Google does not need to run the app to read them. Everything comes from the
// public files the export just wrote, so it can only hold what is already public.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// This file is outside tsconfig's include, so tsx compiles its JSX the classic way.
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AcademyFaq } from '../src/components/academy/AcademyFaq'
import { AiDirectoryView, SeoItemView } from '../src/components/seo/SeoItemView'
import { academyFaqJsonLd } from '../src/lib/academyFaq'
import {
  ACADEMY_PROMISE,
  ACADEMY_STEPS,
  ACADEMY_TAGLINE,
} from '../src/lib/academy'
import { readSeoNames, SITE_URL } from '../src/lib/seoNames'
import { buildPages, itemJsonLd, renderPage, renderSitemap } from './seoPages'
import type { PublicAgentItem, PublicSkillItem } from './seoPages'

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

const AcademyStatic = () => (
  <main
    id="seo-page"
    className="mx-auto w-full max-w-4xl flex-1 space-y-10 px-4 pb-14 pt-8 sm:px-6 sm:pt-12"
  >
    <header>
      <p className="eyebrow text-accent-fg">AgentLemon Academy</p>
      <h1 className="mt-4 text-balance text-4xl font-semibold tracking-[-0.02em]">
        AI made simple: what an AI agent and an AI skill are
      </h1>
      <p className="mt-4 text-pretty text-base text-fg-muted sm:text-lg">
        {ACADEMY_TAGLINE}
      </p>
      <ul className="mt-4 list-disc space-y-1 pl-5 text-fg-muted">
        {ACADEMY_PROMISE.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </header>
    <AcademyFaq />
    <section aria-labelledby="academy-course" className="space-y-4">
      <h2 id="academy-course" className="text-2xl font-semibold">
        The course, step by step
      </h2>
      <ol className="list-decimal space-y-3 pl-5 text-fg-muted">
        {ACADEMY_STEPS.map((step) => (
          <li key={step.id}>
            <strong className="text-fg">{step.title}.</strong> {step.body[0]}
          </li>
        ))}
      </ol>
      <p className="text-fg-muted">
        <a href="/ai/" className="text-accent-fg underline">
          Browse free AI skills and agents
        </a>
      </p>
    </section>
  </main>
)

async function main() {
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

  // The SKILL.md of each named skill, read once.
  const texts = new Map<string, string>()
  for (const skill of skillIndex.skills) {
    if (!names.skill[skill.id]) continue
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

  const { pages, list } = buildPages({
    agents,
    skills: skillIndex.skills,
    skillText: (skill) => texts.get(skill.id) ?? '',
    verified: new Set(verification.v ?? []),
    names,
  })

  for (const page of pages) {
    const dir = resolve(dist, 'ai', page.slug)
    await write(
      resolve(dir, 'index.html'),
      renderPage(template, {
        title: page.title,
        description: page.description,
        canonical: `${SITE_URL}/ai/${page.slug}/`,
        jsonLd: itemJsonLd(page),
        data: page,
        bodyHtml: renderToStaticMarkup(<SeoItemView data={page} />),
      }),
    )
    await write(resolve(dir, 'data.json'), JSON.stringify(page))
  }

  await write(
    resolve(dist, 'ai', 'index.html'),
    renderPage(template, {
      title: 'Free AI Skills and AI Agents Registry',
      description:
        'Browse free AI skills and AI agents you can load into Claude, ChatGPT or Gemini. An open registry of ready-made AI instructions for everyday jobs.',
      canonical: `${SITE_URL}/ai/`,
      jsonLd: [],
      data: list,
      bodyHtml: renderToStaticMarkup(<AiDirectoryView entries={list} />),
    }),
  )
  await write(resolve(dist, 'ai', 'list.json'), JSON.stringify(list))

  await write(
    resolve(dist, 'academy', 'index.html'),
    renderPage(template, {
      title: 'What Is an AI Skill? AI Agent and Skills Registry',
      description:
        'What is an AI agent? What is an AI skill? Learn in plain words what an AI agent registry and an AI skills registry are, then connect one to your AI in minutes.',
      canonical: `${SITE_URL}/academy/`,
      jsonLd: [academyFaqJsonLd()],
      bodyHtml: renderToStaticMarkup(<AcademyStatic />),
    }),
  )

  await write(resolve(dist, 'sitemap.xml'), renderSitemap(pages))
  console.log(`Search build: ${pages.length} item pages, sitemap written`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
