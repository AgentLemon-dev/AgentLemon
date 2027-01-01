import { parseKey, SAVED_KEY_MAX, type SavedKey } from './profileSaves'
import type { StackApp, StackColor } from '../types/stack'

export const PUBLIC_STACKS_MAX = 12
export const PUBLIC_STACK_ITEMS_MAX = 100

export interface PublicStack {
  id: string
  name: string
  app: StackApp
  color: StackColor
  items: SavedKey[]
  pending?: SavedKey[]
}

const APPS: StackApp[] = [
  'claude',
  'chatgpt',
  'gemini',
  'cursor',
  'codex',
  'copilot',
  'other',
]
const COLORS: StackColor[] = [
  'teal',
  'orange',
  'pink',
  'green',
  'purple',
  'ink',
]

/** Anything odd in a stored document is dropped. */
export function parsePublicStacks(
  data: Record<string, unknown> | undefined,
): PublicStack[] {
  if (!data || !Array.isArray(data.stacks)) return []
  const out: PublicStack[] = []
  for (const raw of data.stacks.slice(0, PUBLIC_STACKS_MAX)) {
    const s = raw as Record<string, unknown> | null
    if (
      !s ||
      typeof s.id !== 'string' ||
      typeof s.name !== 'string' ||
      s.name.length === 0 ||
      s.name.length > 40 ||
      !APPS.includes(s.app as StackApp) ||
      !COLORS.includes(s.color as StackColor) ||
      !Array.isArray(s.items)
    )
      continue
    const items = s.items.filter(isSavedKey).slice(0, PUBLIC_STACK_ITEMS_MAX)
    const pending = Array.isArray(s.pending)
      ? s.pending.filter(isSavedKey).filter((key) => items.includes(key))
      : []
    out.push({
      id: s.id.slice(0, 60),
      name: s.name,
      app: s.app as StackApp,
      color: s.color as StackColor,
      items,
      ...(pending.length > 0 && { pending }),
    })
  }
  return out
}

function isSavedKey(key: unknown): key is SavedKey {
  return (
    typeof key === 'string' &&
    key.length <= SAVED_KEY_MAX &&
    parseKey(key) !== null
  )
}

export const sharedStackId = (categoryId: string) => `work:${categoryId}`
export const isCategoryShare = (id: string) =>
  /^work:c[A-Za-z0-9]{1,23}$/.test(id)

export function categoryShare(
  category: { id: string; name: string },
  keys: readonly string[],
  pendingKeys: ReadonlySet<string>,
): PublicStack {
  const items = [...new Set(keys.filter(isSavedKey))]
    .sort()
    .slice(0, PUBLIC_STACK_ITEMS_MAX)
  const pending = items.filter((key) => pendingKeys.has(key))
  return {
    id: sharedStackId(category.id),
    name: category.name,
    app: 'other',
    color: 'teal',
    items,
    ...(pending.length > 0 && { pending }),
  }
}
