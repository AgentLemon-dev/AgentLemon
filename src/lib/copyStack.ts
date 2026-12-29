/**
 * Copy a public stack into your own stacks (README section 4, 2026-12-12). The
 * copy is a new stack of your own: you can rename, recolor, move and delete it
 * like any other. Its items are your own private
 * copies (Save, README section 4, 2026-12-17), up to 100, placed in
 * the new stack. A council is copied with its members (2026-12-29).
 */
import type { PublicStack } from './profileStacks'
import { STACK_NAME_MAX } from './stacks'
import type { PinKind } from './stackPins'

export interface CatalogEntry {
  version: string
  name: string
  author: string
}

export interface CopyPlan {
  name: string
  items: {
    kind: PinKind
    id: string
    version: string
    name: string
    author: string
  }[]
  /** Public councils are copied with their members. */
  councils: string[]
  /** Items that are no longer public. */
  unavailable: number
}

export function planStackCopy(
  stack: PublicStack,
  catalog: ReadonlyMap<string, CatalogEntry>,
): CopyPlan {
  const suffix = ' (copy)'
  const items: CopyPlan['items'] = []
  const councils: string[] = []
  let unavailable = 0
  for (const key of stack.items) {
    const [kind, ...rest] = key.split(':')
    const id = rest.join(':')
    if (kind === 'council') {
      councils.push(id)
      continue
    }
    const found = catalog.get(key)
    if (!found || (kind !== 'agent' && kind !== 'skill')) {
      unavailable += 1
      continue
    }
    items.push({ kind, id, ...found })
  }
  return {
    name: stack.name.slice(0, STACK_NAME_MAX - suffix.length) + suffix,
    items,
    councils,
    unavailable,
  }
}
