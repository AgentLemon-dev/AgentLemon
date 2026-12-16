import { Files } from 'lucide-react'
import { TriangleAlert } from 'lucide-react'
import { CatalogCard } from '@/components/catalog/CatalogCard'
import { AuthorLink } from '@/components/ui'
import { formatRelativeTime } from '@/lib/format'
import { skillTitle } from '@/lib/itemTitle'
import { hasScripts } from './ScriptNotice'
import { formatBytes, skillBytes } from '@/lib/skillRepository'
import type { SkillIndexEntry } from '@/types/skill'

/** The home catalog's card, for a skill. The whole card opens its page. */
export function SkillCard({ skill }: { skill: SkillIndexEntry }) {
  const count = skill.files.length
  return (
    <CatalogCard
      kind="skill"
      item={skill}
      title={skillTitle(skill)}
      tags={skill.tags.slice(0, 3)}
      footer={
        <>
          <AuthorLink author={skill.author} />
          <span
            className="inline-flex shrink-0 items-center gap-1"
            title="Files and size"
          >
            <Files className="size-3.5" aria-hidden="true" />
            {count} {count === 1 ? 'file' : 'files'} ·{' '}
            {formatBytes(skillBytes(skill.files))}
          </span>
        </>
      }
    >
      <p className="mt-2 text-[11px] text-fg-muted">
        Updated {formatRelativeTime(skill.stats.updated_at)}
        {hasScripts(skill.files) && (
          <span
            className="ml-2 inline-flex items-center gap-1"
            title="Scripts run on your device. Review them before running."
          >
            <TriangleAlert className="size-3" aria-hidden="true" />
            Contains scripts
          </span>
        )}
      </p>
    </CatalogCard>
  )
}
