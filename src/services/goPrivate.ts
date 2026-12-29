/**
 * What changes when an account goes private: Public items and bookmarks move
 * to Friends. Nothing moves back when the account goes public again.
 */
import { listMyAgents, setAgentVisibility } from './agents'
import { councilStore } from './councilStore'
import { getProfileSaves, saveProfileSaves } from './profileSaves'
import type { Page } from './profiles'
import { listMySkills, setSkillVisibility, SKILL_PAGE_MAX } from './skills'

type Visibility = 'friends' | 'private'

export interface PublicThing {
  name: string
  move: (to: Visibility) => Promise<unknown>
}

export interface PublicThings {
  /** Councils first: they are checked against members that are still public. */
  items: PublicThing[]
  bookmarks: boolean
}

async function every<T>(page: (after?: string) => Promise<Page<T>>) {
  const items: T[] = []
  let after: string | undefined
  for (let n = 0; n < 50; n += 1) {
    const next = await page(after)
    items.push(...next.items)
    if (!next.cursor) return items
    after = next.cursor
  }
  throw new Error('Too many items to check.')
}

export async function findPublic(uid: string): Promise<PublicThings> {
  const councils = await councilStore()
  const [groups, agents, skills, saves] = await Promise.all([
    every((after) => councils.listMine(after)),
    every((after) => listMyAgents(50, after)),
    every((after) => listMySkills(SKILL_PAGE_MAX, after)),
    getProfileSaves(uid),
  ])
  const isPublic = (item: { visibility: string }) =>
    item.visibility === 'public'
  return {
    items: [
      ...groups.filter(isPublic).map((c) => ({
        name: c.name,
        move: (to: Visibility) => councils.setVisibility(c.id, to),
      })),
      ...agents.filter(isPublic).map((a) => ({
        name: a.name,
        move: (to: Visibility) => setAgentVisibility(a.id, to),
      })),
      ...skills.filter(isPublic).map((s) => ({
        name: s.name,
        move: (to: Visibility) => setSkillVisibility(s.id, to),
      })),
    ],
    bookmarks: saves?.visibility === 'public',
  }
}

/**
 * Moves everything found. An item that cannot be shared with friends (for
 * example a failed safety check) is made Private instead. Returns the names of
 * whatever is still Public.
 */
export async function movePublic(
  uid: string,
  found: PublicThings,
): Promise<{ madePrivate: string[]; failed: string[] }> {
  const madePrivate: string[] = []
  const failed: string[] = []
  for (const item of found.items) {
    try {
      await item.move('friends')
    } catch {
      try {
        await item.move('private')
        madePrivate.push(item.name)
      } catch {
        failed.push(item.name)
      }
    }
  }
  if (found.bookmarks) {
    try {
      const saves = await getProfileSaves(uid)
      if (saves) await saveProfileSaves({ ...saves, visibility: 'friends' })
    } catch {
      failed.push('Bookmarks tab')
    }
  }
  return { madePrivate, failed }
}
