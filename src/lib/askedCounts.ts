/**
 * Which removed items have an open request for review, for the numbers in the
 * Review queue. Filled by whoever reads the Removed lists.
 */
import { useSyncExternalStore } from 'react'
import type { CopyKind } from './savedCopies'

let asked: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()

function publish(next: ReadonlySet<string>) {
  asked = next
  for (const notify of listeners) notify()
}

/** Replaces what is known about one kind. */
export function setAsked(kind: CopyKind, ids: readonly string[]) {
  publish(
    new Set([
      ...[...asked].filter((key) => !key.startsWith(`${kind}:`)),
      ...ids.map((id) => `${kind}:${id}`),
    ]),
  )
}

export function clearAsked(kind: CopyKind, id: string) {
  publish(new Set([...asked].filter((key) => key !== `${kind}:${id}`)))
}

export const askedCount = (kind: CopyKind) =>
  [...asked].filter((key) => key.startsWith(`${kind}:`)).length

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Every open request, for the Review queue link in the menu. */
export function useAskedTotal(): number {
  const count = () => asked.size
  return useSyncExternalStore(subscribe, count, count)
}

export function useAskedCount(kind: CopyKind): number {
  const count = () => askedCount(kind)
  return useSyncExternalStore(subscribe, count, count)
}
