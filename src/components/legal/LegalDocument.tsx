import type { ReactNode } from 'react'
import { PRIVACY_VERSION, TERMS_VERSION } from '@/lib/legal'
import { PRIVACY_TEXT } from './text/privacy'
import { TERMS_TEXT } from './text/terms'

export type LegalKind = 'terms' | 'privacy'

export const LEGAL_TITLES: Record<LegalKind, string> = {
  terms: 'Terms of Service',
  privacy: 'Privacy Policy',
}

const TEXT: Record<LegalKind, string> = {
  terms: TERMS_TEXT,
  privacy: PRIVACY_TEXT,
}

/** '2026-12-30' is shown as December 30, 2026. */
const effectiveDate = (version: string) =>
  version !== 'draft'
    ? new Date(`${version}T00:00:00Z`).toLocaleDateString('en-US', {
        dateStyle: 'long',
        timeZone: 'UTC',
      })
    : 'to be set on launch day'

const linkClass = 'underline underline-offset-2 hover:text-accent-fg'

/** **bold** and [text](https://…), which is all the documents use. */
function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https:[^)]+\))/)
    .map((part, i) => {
      if (part.startsWith('**'))
        return <strong key={i}>{part.slice(2, -2)}</strong>
      const link = /^\[([^\]]+)\]\((https:[^)]+)\)$/.exec(part)
      if (!link) return part
      return (
        <a
          key={i}
          href={link[2]}
          target="_blank"
          rel="noreferrer"
          className={linkClass}
        >
          {link[1]}
        </a>
      )
    })
}

const cells = (row: string) => row.slice(2, -2).split(' | ')

/** The first row is the heading. Two columns, stacked on a narrow screen. */
function Table({ rows }: { rows: string[] }) {
  const [head, ...body] = rows.map(cells)
  return (
    <table className="w-full table-fixed border-collapse text-left text-sm [overflow-wrap:anywhere]">
      <thead>
        <tr>
          {head.map((cell) => (
            <th key={cell} className="border border-line p-2 align-top">
              {cell}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {body.map((row) => (
          <tr key={row[0]}>
            {row.map((cell, i) => (
              <td key={i} className="border border-line p-2 align-top">
                {inline(cell)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** A block is a heading, a list, a table or a paragraph. */
function block(source: string, key: number) {
  const lines = source.split('\n')
  if (source.startsWith('## '))
    return (
      <h2 key={key} className="pt-4 text-xl font-semibold tracking-normal">
        {source.slice(3)}
      </h2>
    )
  if (source.startsWith('- '))
    return (
      <ul key={key} className="list-disc space-y-2 pl-5">
        {lines.map((line, i) => (
          <li key={i}>{inline(line.slice(2))}</li>
        ))}
      </ul>
    )
  if (source.startsWith('1. '))
    return (
      <ol key={key} className="list-decimal space-y-2 pl-5">
        {lines.map((line, i) => (
          <li key={i}>{inline(line.replace(/^\d+\. /, ''))}</li>
        ))}
      </ol>
    )
  if (source.startsWith('| ')) return <Table key={key} rows={lines} />
  return <p key={key}>{inline(source)}</p>
}

/**
 * The text of a legal page. It has no router or browser calls, so the same
 * markup is shown by the app and written into the page's HTML at build time
 * (scripts/build-seo.tsx).
 */
export function LegalDocument({ kind }: { kind: LegalKind }) {
  return (
    <>
      <p data-testid="legal-version">
        <strong>
          Effective date:{' '}
          {effectiveDate(kind === 'terms' ? TERMS_VERSION : PRIVACY_VERSION)}
        </strong>
      </p>
      {TEXT[kind].trim().split('\n\n').map(block)}
    </>
  )
}
