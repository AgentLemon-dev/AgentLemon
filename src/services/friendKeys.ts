import { listSharedAgents } from './agents'
import { councilStore } from './councilStore'
import type { Page } from './profiles'
import { listSharedSkills, SKILL_PAGE_MAX } from './skills'

export interface FriendItem {
  key: `${'agent' | 'skill' | 'council'}:${string}`
  kind: 'agent' | 'skill' | 'council'
  id: string
  name: string
  description: string
}

/** Stops a runaway loop; far above what a stack or a profile can hold. */
const MAX_PAGES = 20

async function every<T>(page: (after?: string) => Promise<Page<T>>) {
  const items: T[] = []
  let after: string | undefined
  for (let n = 0; n < MAX_PAGES; n += 1) {
    const next = await page(after)
    items.push(...next.items)
    if (!next.cursor) break
    after = next.cursor
  }
  return items
}

/** Someone's friends-only items. Only they and their friends can read them. */
export async function loadFriendItems(owner: string): Promise<FriendItem[]> {
  const councils = await councilStore()
  const [agents, skills, groups] = await Promise.all([
    every((after) => listSharedAgents(owner, 50, after)),
    every((after) => listSharedSkills(owner, SKILL_PAGE_MAX, after)),
    every((after) => councils.listShared(owner, after)),
  ])
  const row = (
    kind: FriendItem['kind'],
    item: { id: string; name: string; description: string },
  ): FriendItem => ({
    key: `${kind}:${item.id}`,
    kind,
    id: item.id,
    name: item.name,
    description: item.description,
  })
  return [
    ...agents.map((item) => row('agent', item)),
    ...skills.map((item) => row('skill', item)),
    ...groups.map((item) => row('council', item)),
  ]
}

export async function loadFriendKeys(owner: string): Promise<Set<string>> {
  return new Set((await loadFriendItems(owner)).map((item) => item.key))
}
