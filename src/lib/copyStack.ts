import type { PublicStack } from './profileStacks'
import type { PinKind } from './stackPins'
import { MAX_CATEGORY_NAME } from './workCategories'

export interface CatalogEntry {
  version: string
  name: string
  author: string
}

export function planStackCopy(
  stack: PublicStack,
  catalog: ReadonlyMap<string, CatalogEntry>,
) {
  const items: { kind: PinKind; id: string }[] = []
  const councils: string[] = []
  let unavailable = 0
  for (const key of stack.items) {
    const [kind, id] = key.split(':')
    if (kind === 'council') councils.push(id)
    else if ((kind === 'agent' || kind === 'skill') && catalog.has(key))
      items.push({ kind, id })
    else unavailable++
  }
  return {
    name: stack.name.slice(0, MAX_CATEGORY_NAME),
    items,
    councils,
    unavailable,
  }
}
