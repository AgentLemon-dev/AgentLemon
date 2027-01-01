import type { PublicStack } from './profileStacks'
import type { PinKind } from './stackPins'
import { MAX_CATEGORY_NAME, type WorkItemKind } from './workCategories'
import { verificationOf } from './verification'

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

export type LiveRecordRead =
  | {
      kind: 'ok'
      visibility: 'public' | 'friends' | 'private'
      review_status: 'pending' | 'approved' | 'rejected'
      name: string
      members?: readonly { kind: 'agent' | 'skill'; id: string }[]
    }
  | { kind: 'missing' }
  | { kind: 'denied' }
  | { kind: 'error' }

export interface VerificationSnapshot {
  v: string[]
  u: string[]
}

export type ResolvedItemStatus =
  | { status: 'verified'; name: string }
  | { status: 'pending'; name: string | null; seenPublic: boolean }
  | { status: 'unverified'; name: string }
  | {
      status: 'removed'
      name: string | null
      reason: 'pulled' | 'missing' | 'not_public'
    }
  | { status: 'unknown' }

export function resolveLiveStatus(options: {
  kind: WorkItemKind
  id: string
  inStackPending: boolean
  seenPublicBefore: boolean
  pulled: ReadonlySet<string> | null
  verification: VerificationSnapshot | null
  live: LiveRecordRead
  staticName?: string | null
  memberStatuses?: readonly ResolvedItemStatus[]
}): ResolvedItemStatus {
  const {
    kind,
    id,
    inStackPending,
    seenPublicBefore,
    pulled,
    verification,
    live,
    staticName = null,
    memberStatuses,
  } = options
  const key = `${kind}:${id}`

  if (!pulled || live.kind === 'error') return { status: 'unknown' }
  if (pulled.has(key))
    return {
      status: 'removed',
      name: live.kind === 'ok' ? live.name : staticName,
      reason: 'pulled',
    }
  if (live.kind === 'missing')
    return { status: 'removed', name: staticName, reason: 'missing' }
  if (live.kind === 'denied') {
    if (seenPublicBefore)
      return { status: 'removed', name: staticName, reason: 'not_public' }
    if (inStackPending)
      return { status: 'pending', name: null, seenPublic: false }
    return { status: 'removed', name: staticName, reason: 'not_public' }
  }

  if (live.visibility !== 'public' || live.review_status === 'rejected')
    return { status: 'removed', name: live.name, reason: 'not_public' }
  if (live.review_status === 'pending')
    return { status: 'pending', name: live.name, seenPublic: true }

  if (!verification)
    return { status: 'pending', name: live.name, seenPublic: true }

  const verdict = verificationOf(verification, kind, id)
  if (verdict === 'unverified') return { status: 'unverified', name: live.name }
  if (verdict !== 'verified')
    return { status: 'pending', name: live.name, seenPublic: true }

  if (kind === 'council' && memberStatuses) {
    if (memberStatuses.some((m) => m.status === 'unknown'))
      return { status: 'unknown' }
    if (memberStatuses.some((m) => m.status === 'unverified'))
      return { status: 'unverified', name: live.name }
    const removedMember = memberStatuses.find((m) => m.status === 'removed')
    if (removedMember)
      return {
        status: 'removed',
        name: live.name,
        reason: removedMember.reason === 'pulled' ? 'pulled' : 'not_public',
      }
    if (memberStatuses.some((m) => m.status === 'pending'))
      return { status: 'pending', name: live.name, seenPublic: true }
  }

  return { status: 'verified', name: live.name }
}

const KIND_WORD: Record<WorkItemKind, string> = {
  agent: 'agent',
  skill: 'skill',
  council: 'council',
}

export function waitingItemLabel(kind: WorkItemKind): string {
  return `${KIND_WORD[kind][0].toUpperCase()}${KIND_WORD[kind].slice(1)} waiting for its check`
}

export function formatRemovalNotice(options: {
  kind: WorkItemKind
  stackName: string
  status: 'unverified' | 'removed'
  name: string | null
  reason?: 'pulled' | 'missing' | 'not_public'
}): string {
  const { kind, stackName, status, name, reason } = options
  if (status === 'unverified' && name)
    return `${name} didn't pass AgentLemon's check, so it was removed from ${stackName}.`
  if (reason === 'pulled' && name)
    return `${name} was removed from ${stackName} because it was removed as harmful.`
  if (name)
    return `${name} was removed from ${stackName} because it isn't public anymore.`
  return `1 ${KIND_WORD[kind]} was removed from ${stackName} because it isn't public anymore.`
}

function joinList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`
}

export function formatCopyStackMessage(options: {
  name: string
  readyCount: number
  waitingCount: number
  pulledNames?: readonly string[]
  unverifiedNames: readonly string[]
  notPublicNames?: readonly string[]
  failedCopyNames?: readonly string[]
  unavailableNames?: readonly string[]
  unnamedUnavailableCount?: number
}): string {
  const {
    name,
    readyCount,
    waitingCount,
    pulledNames = [],
    unverifiedNames,
    notPublicNames = [],
    failedCopyNames = [],
    unavailableNames = [],
    unnamedUnavailableCount = 0,
  } = options
  const parts: string[] = [`Copied as ${name}.`]
  if (readyCount > 0 && waitingCount > 0) {
    parts.push(
      `${readyCount} ${readyCount === 1 ? 'item is' : 'items are'} ready and ${waitingCount} ${waitingCount === 1 ? 'is' : 'are'} waiting for ${waitingCount === 1 ? 'its' : 'their'} check.`,
    )
  } else if (readyCount > 0) {
    parts.push(
      `${readyCount} ${readyCount === 1 ? 'item is' : 'items are'} ready.`,
    )
  } else if (waitingCount > 0) {
    parts.push(
      `${waitingCount} ${waitingCount === 1 ? 'item is' : 'items are'} waiting for ${waitingCount === 1 ? 'its' : 'their'} check.`,
    )
  }
  if (pulledNames.length > 0) {
    parts.push(
      `${joinList(pulledNames)} ${pulledNames.length === 1 ? 'was' : 'were'} removed as harmful, so ${pulledNames.length === 1 ? "it wasn't" : "they weren't"} copied.`,
    )
  }
  if (unverifiedNames.length > 0) {
    parts.push(
      `${joinList(unverifiedNames)} didn't pass AgentLemon's check, so ${unverifiedNames.length === 1 ? "it wasn't" : "they weren't"} copied.`,
    )
  }
  const notPublic = [...notPublicNames, ...unavailableNames]
  if (notPublic.length > 0 && unnamedUnavailableCount > 0) {
    const total = notPublic.length + unnamedUnavailableCount
    parts.push(
      `${joinList(notPublic)} and ${unnamedUnavailableCount} other ${unnamedUnavailableCount === 1 ? 'item' : 'items'} ${total === 1 ? 'is' : 'are'} not public anymore, so they weren't copied.`,
    )
  } else if (notPublic.length > 0) {
    parts.push(
      `${joinList(notPublic)} ${notPublic.length === 1 ? 'is' : 'are'} not public anymore, so ${notPublic.length === 1 ? "it wasn't" : "they weren't"} copied.`,
    )
  } else if (unnamedUnavailableCount > 0) {
    parts.push(
      `${unnamedUnavailableCount} ${unnamedUnavailableCount === 1 ? 'item is' : 'items are'} not public anymore, so ${unnamedUnavailableCount === 1 ? "it wasn't" : "they weren't"} copied.`,
    )
  }
  if (failedCopyNames.length > 0) {
    parts.push(`${joinList(failedCopyNames)} could not be copied.`)
  }
  return parts.join(' ')
}
