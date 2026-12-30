import { Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { CatalogCard } from '@/components/catalog/CatalogCard'
import { catalogGridClass } from '@/components/catalog/CatalogPage'
import { SkillCard } from '@/components/skills/SkillCard'
import { AuthorTag } from '@/components/ui'
import { catalogComparators } from '@/lib/catalogSort'
import { useLiveDelta } from '@/lib/liveCatalog'
import { mergeLive } from '@/lib/liveMerge'
import { useWithoutPulled } from '@/lib/pulledList'
import { skillRepository } from '@/lib/skillRepository'
import { publicCouncils } from '@/services/councilPublic'
import type { CouncilIndexEntry } from '@/types/council'
import type { SkillIndexEntry } from '@/types/skill'

export interface PublicLists {
  skills: SkillIndexEntry[] | null
  councils: CouncilIndexEntry[] | null
}

/**
 * This author's public skills and councils, read from the static
 * `skills.json` and `councils.json`. A signed-out visitor reads nothing else;
 * signed-in people also get newer skills and lose removed ones at once.
 */
export function usePublicLists(handle: string): PublicLists {
  const [skills, setSkills] = useState<SkillIndexEntry[] | null>(null)
  const [councils, setCouncils] = useState<CouncilIndexEntry[] | null>(null)
  useEffect(() => {
    let live = true
    skillRepository
      .listSkills()
      .then((result) => live && setSkills(result.skills))
      .catch(() => live && setSkills([]))
    publicCouncils
      .list()
      .then((list) => live && setCouncils(list))
      .catch(() => live && setCouncils([]))
    return () => {
      live = false
    }
  }, [])
  const live = useLiveDelta(skills !== null)
  const withoutPulled = useWithoutPulled()
  return useMemo(
    () => ({
      skills:
        (skills && withoutPulled('skill', mergeLive(skills, live?.skills)))
          ?.filter((skill) => skill.author.handle === handle)
          .sort(catalogComparators.newest) ?? null,
      councils:
        (councils && withoutPulled('council', councils))
          ?.filter((council) => council.author.handle === handle)
          .sort(catalogComparators.newest) ?? null,
    }),
    [skills, councils, handle, live, withoutPulled],
  )
}

export function PublicSkills({ skills }: { skills: SkillIndexEntry[] | null }) {
  if (!skills) return <p role="status">Loading skills…</p>
  return (
    <ul className={catalogGridClass}>
      {skills.map((skill) => (
        <li key={skill.id}>
          <SkillCard skill={skill} />
        </li>
      ))}
    </ul>
  )
}

export function PublicCouncils({
  councils,
}: {
  councils: CouncilIndexEntry[] | null
}) {
  if (!councils) return <p role="status">Loading councils…</p>
  return (
    <ul className={catalogGridClass}>
      {councils.map((council) => (
        <li key={council.id}>
          <CatalogCard
            kind="council"
            item={council}
            footer={
              <>
                <AuthorTag author={council.author} />
                <span className="inline-flex shrink-0 items-center gap-1">
                  <Users className="size-3.5" aria-hidden="true" />
                  {council.member_count} members
                </span>
              </>
            }
          />
        </li>
      ))}
    </ul>
  )
}
