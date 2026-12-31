import { ArrowLeft } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PageHold, PageShell } from '@/components/PageShell'
import { ownerScopedId, skillTitle } from '@/lib/itemTitle'
import { SkillBadge } from '@/components/skills/parts'
import { SkillDetail } from '@/components/skills/SkillDetail'
import { textLink } from '@/components/studio/parts'
import { SearchNameLine } from '@/components/seo/SearchNameLine'
import { currentSkill, useCurrentItem } from '@/lib/currentItem'
import { useLiveDelta } from '@/lib/liveCatalog'
import { mergeLive } from '@/lib/liveMerge'
import { usePulled } from '@/lib/pulledList'
import { applyItemSeo } from '@/lib/seoTags'
import { skillRepository, type SkillIndexResult } from '@/lib/skillRepository'
import { closeDetail, Link, useRoute } from '@/router/Router'
import { BlockedItemNotice } from '@/components/blocks/BlockedItemNotice'
import { isBlockedUser, useBlockedUsers } from '@/lib/blockedUsers'

/**
 * One public skill, from skills.json and its version file. A skill approved
 * since the last rebuild comes from a small live query after first paint.
 */
export default function SkillPage() {
  const { route, go } = useRoute()
  const id = route.params.id
  const [index, setIndex] = useState<SkillIndexResult | null>(null)
  const blockedUsers = useBlockedUsers()
  const pulled = usePulled()

  useEffect(() => {
    let active = true
    skillRepository.listSkills().then((r) => active && setIndex(r))
    return () => {
      active = false
    }
  }, [])

  const live = useLiveDelta(index?.state === 'ready')
  const listed = index ? mergeLive(index.skills, live?.skills) : []
  const settled = index?.state === 'ready' && live !== null
  const current = useCurrentItem(
    settled && !listed.some((s) => s.id === id) ? id : null,
    currentSkill,
  )
  const skills = current.item ? [...listed, current.item] : listed

  // Keep the title and description search engines were given for this skill.
  const found = skills.find((s) => s.id === id)
  const ownTitle = found ? skillTitle(found) : null
  useEffect(
    () => (ownTitle ? applyItemSeo('skill', id, ownTitle) : undefined),
    [id, ownTitle],
  )

  if (!index) return <PageHold />
  const skill = skills.find((s) => s.id === id)
  // Not in the static list: it may be brand new, so wait for the live query.
  if (!skill && index.state === 'ready' && live === null) return <PageHold />
  if (!skill && current.pending) return <PageHold />
  const back = (
    <Link to="/skills" className={`${textLink} inline-flex items-center gap-1`}>
      <ArrowLeft className="size-4" aria-hidden="true" />
      All skills
    </Link>
  )

  if (pulled.has(`skill:${id}`))
    return (
      <PageShell title="Skill removed">
        <p>This was removed as harmful.</p>
        <p className="mt-4">{back}</p>
      </PageShell>
    )

  if (!skill)
    return (
      <PageShell title="Skill not found">
        <p>
          {index.state === 'error'
            ? 'The skills list failed to load. Check your connection and reload the page.'
            : `No public skill is called ${id}. It may be private, waiting for review, or taken down.`}
        </p>
        <p className="mt-4">{back}</p>
      </PageShell>
    )

  if (isBlockedUser(blockedUsers, skill.author))
    return (
      <PageShell title="Skill hidden">
        <BlockedItemNotice author={skill.author} noun="skill" />
        <p className="mt-8">{back}</p>
      </PageShell>
    )

  return (
    <PageShell
      title={skillTitle(skill)}
      onClose={() => closeDetail(go, '/skills')}
    >
      <SearchNameLine kind="skill" id={skill.id} className="-mt-1 mb-2" />
      <div className="-mt-1 mb-5 flex flex-wrap items-center gap-x-4 gap-y-1">
        <SkillBadge />
        <code className="break-all font-mono text-xs text-fg-muted">
          {ownerScopedId(skill.author.handle, skill.id)} · v{skill.version}
        </code>
      </div>
      <SkillDetail
        key={`${skill.id}@${skill.version}`}
        skill={skill}
        loadFiles={() =>
          skillRepository
            .getSkillVersion(skill.id, skill.version)
            .then((v) => v.files)
        }
      />
      <p className="mt-8">{back}</p>
    </PageShell>
  )
}
