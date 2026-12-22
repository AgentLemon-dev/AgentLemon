// The body of a search page (/ai/<slug>/). Plain markup with no hooks and no
// router, so the build can render it to static HTML (what Google reads) and
// the site can render the same thing. Links are ordinary anchors.
import { displayAuthorHandle } from '@/lib/authorBranding'
import { itemPath, seoPath } from '@/lib/seoNames'
import { kindWord } from '@/lib/seoPage'
import type { SeoListEntry, SeoPageData } from '@/lib/seoPage'

const primary =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-semibold text-accent-ink'
const secondary =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-surface-2 px-6 text-sm font-semibold text-fg'

export function SeoItemView({ data }: { data: SeoPageData }) {
  const word = kindWord(data.kind)
  const open = itemPath(data.kind, data.id)
  const handle = displayAuthorHandle(data.authorHandle)
  return (
    <main
      id="seo-page"
      className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-4 pb-14 pt-8 sm:px-6 sm:pt-12"
    >
      <nav aria-label="Breadcrumb" className="text-sm text-fg-muted">
        <a href="/" className="hover:text-fg">
          AgentLemon
        </a>
        <span aria-hidden="true"> / </span>
        <a href="/ai/" className="hover:text-fg">
          Free AI skills and agents
        </a>
      </nav>
      <header>
        <p className="eyebrow text-accent-fg">Free {word}</p>
        <h1 className="mt-4 text-balance text-4xl font-semibold tracking-[-0.02em]">
          {data.title}
        </h1>
        <p className="mt-4 text-pretty text-base text-fg-muted sm:text-lg">
          {data.description}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href={open} className={primary}>
            Open this {data.kind}
          </a>
          <a href="/academy/" className={secondary}>
            How to use it with your AI
          </a>
        </div>
      </header>

      <section aria-labelledby="seo-about" className="space-y-3">
        <h2 id="seo-about" className="text-xl font-semibold">
          What it is
        </h2>
        <p className="text-fg-muted">{data.summary}</p>
        <p className="text-fg-muted">
          This {word} is listed on AgentLemon, an open registry where people
          publish AI skills and agents and any AI app can load them. It is free
          to use. AgentLemon reviews public items before showing them as
          Verified.
        </p>
      </section>

      {data.blocks.length > 0 && (
        <section aria-labelledby="seo-inside" className="space-y-3">
          <h2 id="seo-inside" className="text-xl font-semibold">
            {data.kind === 'skill'
              ? 'What the skill tells your AI'
              : 'How it works'}
          </h2>
          <div className="space-y-3 text-fg-muted">
            <Blocks data={data} />
          </div>
          <p className="text-sm text-fg-muted">
            This is the start of it.{' '}
            <a href={open} className="text-accent-fg underline">
              Open the full {data.kind}
            </a>{' '}
            to read, save, or use all of it.
          </p>
        </section>
      )}

      {data.checks.length > 0 && (
        <section aria-labelledby="seo-checks" className="space-y-3">
          <h2 id="seo-checks" className="text-xl font-semibold">
            What it checks before it answers
          </h2>
          <ul className="list-disc space-y-1 pl-5 text-fg-muted">
            {data.checks.map((check) => (
              <li key={check}>{check}</li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="seo-use" className="space-y-3">
        <h2 id="seo-use" className="text-xl font-semibold">
          How to use it
        </h2>
        <ol className="list-decimal space-y-1 pl-5 text-fg-muted">
          <li>
            Connect AgentLemon to your AI app (Claude, ChatGPT, Gemini and
            others). The{' '}
            <a href="/academy/" className="text-accent-fg underline">
              AgentLemon Academy
            </a>{' '}
            walks you through it in a few minutes.
          </li>
          <li>
            Ask your AI to use &ldquo;{data.name}&rdquo; from AgentLemon, or
            open the {data.kind} and press Install.
          </li>
          <li>Save your own version to edit it, or add it to a stack.</li>
        </ol>
      </section>

      <section aria-labelledby="seo-facts" className="space-y-3">
        <h2 id="seo-facts" className="text-xl font-semibold">
          Details
        </h2>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-fg-muted">Published as</dt>
          <dd>{data.name}</dd>
          <dt className="text-fg-muted">By</dt>
          <dd>
            <a
              href={`/u/${encodeURIComponent(handle)}`}
              className="hover:underline"
            >
              {data.authorName} (@{handle})
            </a>
          </dd>
          <dt className="text-fg-muted">Version</dt>
          <dd>{data.version}</dd>
          {data.updated && (
            <>
              <dt className="text-fg-muted">Updated</dt>
              <dd>{data.updated.slice(0, 10)}</dd>
            </>
          )}
          {data.tools.length > 0 && (
            <>
              <dt className="text-fg-muted">Tools it expects</dt>
              <dd>{data.tools.join(', ')}</dd>
            </>
          )}
          {data.tags.length > 0 && (
            <>
              <dt className="text-fg-muted">Topics</dt>
              <dd>{data.tags.join(', ')}</dd>
            </>
          )}
        </dl>
      </section>
    </main>
  )
}

/** Headings, paragraphs and runs of list items, in order. */
function Blocks({ data }: { data: SeoPageData }) {
  const out: React.ReactNode[] = []
  let items: string[] = []
  const flush = (key: number) => {
    if (!items.length) return
    out.push(
      <ul key={`ul${key}`} className="list-disc space-y-1 pl-5">
        {items.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>,
    )
    items = []
  }
  data.blocks.forEach((block, i) => {
    if (block.t === 'li') {
      items.push(block.text)
      return
    }
    flush(i)
    out.push(
      block.t === 'h' ? (
        <h3 key={i} className="pt-2 text-base font-semibold text-fg">
          {block.text}
        </h3>
      ) : (
        <p key={i}>{block.text}</p>
      ),
    )
  })
  flush(data.blocks.length)
  return <>{out}</>
}

export function AiDirectoryView({ entries }: { entries: SeoListEntry[] }) {
  const groups = [
    { kind: 'skill', heading: 'Free AI skills' },
    { kind: 'agent', heading: 'Free AI agents' },
  ] as const
  return (
    <main
      id="seo-page"
      className="mx-auto w-full max-w-4xl flex-1 space-y-10 px-4 pb-14 pt-8 sm:px-6 sm:pt-12"
    >
      <header>
        <p className="eyebrow text-accent-fg">AI skills and agent registry</p>
        <h1 className="mt-4 text-balance text-4xl font-semibold tracking-[-0.02em]">
          Free AI skills and agents
        </h1>
        <p className="mt-4 max-w-2xl text-pretty text-base text-fg-muted sm:text-lg">
          AgentLemon is an open registry of AI skills and AI agents. Each one is
          a ready-made set of instructions that any AI app can load to do a job
          well. Pick one below, or{' '}
          <a href="/academy/" className="text-accent-fg underline">
            learn what an AI skill and an AI agent are
          </a>
          .
        </p>
      </header>
      {groups.map(({ kind, heading }) => {
        const list = entries.filter((e) => e.kind === kind)
        if (!list.length) return null
        return (
          <section
            key={kind}
            aria-labelledby={`dir-${kind}`}
            className="space-y-4"
          >
            <h2 id={`dir-${kind}`} className="text-2xl font-semibold">
              {heading}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {list.map((entry) => (
                <li key={entry.slug} className="rounded-3xl bg-surface p-5">
                  <a
                    href={seoPath(entry.slug)}
                    className="font-semibold hover:underline"
                  >
                    {entry.title}
                  </a>
                  <p className="mt-1 text-sm text-fg-muted">
                    {entry.description}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </main>
  )
}
