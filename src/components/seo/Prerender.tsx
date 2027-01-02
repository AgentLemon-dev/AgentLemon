// The text of an item's own page, written into its HTML at build time, for
// crawlers that read the page without running the app. It carries what the
// card shows once loaded (the author's name, description and content) and is
// visually hidden, so a visitor sees the card and only the card; the app
// replaces it as soon as it starts. No hooks and no router: plain markup.
import { displayAuthorHandle } from '@/lib/authorBranding'
import type { ReactNode } from 'react'
import type { SeoBlock, SeoPageData } from '@/lib/seoPage'

export function ItemPrerender({ data }: { data: SeoPageData }) {
  return (
    <main id="seo-prerender" className="sr-only">
      <h1>{data.name}</h1>
      {data.searchTitle !== data.name && <p>{data.searchTitle}</p>}
      <p>{data.summary}</p>
      <p>
        By {data.authorName} (@{displayAuthorHandle(data.authorHandle)}),
        version {data.version}
        {data.tags.length ? `. Topics: ${data.tags.join(', ')}` : ''}
      </p>
      {!!data.members?.length && (
        <>
          <h2>Members</h2>
          <ul>
            {data.members.map((member) => (
              <li key={member}>{member}</li>
            ))}
          </ul>
        </>
      )}
      <Blocks blocks={data.blocks} />
      {data.checks.length > 0 && (
        <>
          <h2>Checks before it answers</h2>
          <ul>
            {data.checks.map((check) => (
              <li key={check}>{check}</li>
            ))}
          </ul>
        </>
      )}
      {data.tools.length > 0 && (
        <p>Tools it expects: {data.tools.join(', ')}</p>
      )}
    </main>
  )
}

/** Headings, paragraphs, and runs of list items kept together as one list. */
function Blocks({ blocks }: { blocks: SeoBlock[] }) {
  const out: ReactNode[] = []
  let items: string[] = []
  const flush = (key: number) => {
    if (!items.length) return
    out.push(
      <ul key={`ul${key}`}>
        {items.map((text, i) => (
          <li key={i}>{text}</li>
        ))}
      </ul>,
    )
    items = []
  }
  blocks.forEach((block, i) => {
    if (block.t === 'li') {
      items.push(block.text)
      return
    }
    flush(i)
    out.push(
      block.t === 'h' ? (
        <h2 key={i}>{block.text}</h2>
      ) : (
        <p key={i}>{block.text}</p>
      ),
    )
  })
  flush(blocks.length)
  return <>{out}</>
}
