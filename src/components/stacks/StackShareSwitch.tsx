import { useAccountPrivate } from '@/components/profile/useAccountPrivate'
import { useState } from 'react'
import { ChatDialog } from '@/components/chat/ChatDialog'
import { Link } from '@/router/Router'
import type { Stack } from '@/types/stack'
import { primaryButton, secondaryButton } from '../studio/parts'
import { cn } from '../ui'
import type { LoadedItem } from './useStacks'
import type { usePublicStacks } from './usePublicStacks'
import { useStackNameVerdict } from './useStackNameVerdict'

type Sharing = ReturnType<typeof usePublicStacks>

/**
 * The public or private switch for one stack. A stack that holds items that
 * are not public cannot be switched on. Instead a dialog says why and sends
 * the person to My items, where each item goes through the normal publishing
 * review (the automatic reviewer checks every public item; nothing is made
 * public here).
 * Pinned items from others count as public already.
 */
export function StackShareSwitch({
  stack,
  items,
  sharing,
  compact = false,
}: {
  stack: Stack
  items: readonly LoadedItem[]
  sharing: Sharing
  compact?: boolean
}) {
  const [asking, setAsking] = useState(false)
  const isPrivate = useAccountPrivate()
  const on = sharing.isPublic(stack.id)
  const blockers = sharing.privateKeys(stack.id)
  const nameVerdict = useStackNameVerdict(stack.id, stack.name, on)
  const nameOf = (key: string) => {
    const [kind, ...rest] = key.split(':')
    const id = rest.join(':')
    return (
      items.find((item) => item.kind === kind && item.id === id)?.name ?? id
    )
  }

  function flip() {
    if (on) void sharing.setPublic(stack.id, false)
    else if (blockers.length > 0) setAsking(true)
    else void sharing.setPublic(stack.id, true)
  }

  return (
    <>
      <div
        className={cn(
          'flex items-center justify-between gap-3',
          compact && 'mt-3 border-t border-line pt-3',
        )}
      >
        <span className="text-sm font-medium text-fg">
          {on
            ? isPrivate
              ? 'Shared with followers'
              : 'Public on your profile'
            : 'Private'}
          <span className="font-normal text-fg-muted">
            {on
              ? isPrivate
                ? ' · only approved followers see this stack'
                : ' · anyone can see this stack'
              : ' · only you see this stack'}
          </span>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={`Show ${stack.name} on your profile`}
          disabled={!sharing.ready || sharing.busy}
          onClick={flip}
          className={cn(
            // A visible track and knob in every theme (README section 4, 2026-12-16).
            'relative h-7 w-12 shrink-0 rounded-full border-2 border-fg transition disabled:opacity-50',
            on ? 'bg-accent' : 'bg-surface',
          )}
        >
          <span
            className={cn(
              'absolute top-[2px] size-5 rounded-full bg-fg transition-all',
              on ? 'left-[22px]' : 'left-[2px]',
            )}
          />
        </button>
      </div>
      {nameVerdict && (
        <p role="status" className="mt-2 text-sm text-danger-text">
          {nameVerdict.reasons.find((r) => r.why)?.why ??
            'The automatic review could not approve this name.'}{' '}
          <span className="text-fg-muted">
            Rename the stack, then switch it on again.
          </span>
        </p>
      )}
      {sharing.notice && (
        <p role="status" className="mt-2 text-sm text-fg-muted">
          {sharing.notice}
        </p>
      )}
      {sharing.error && (
        <p role="alert" className="mt-2 text-sm text-danger-text">
          {sharing.error}
        </p>
      )}
      {asking && (
        <ChatDialog
          title={
            isPrivate
              ? 'This stack has items only you can see'
              : 'This stack has items that are not public'
          }
          close={() => setAsking(false)}
        >
          <p>
            {isPrivate
              ? 'Followers you approved see this stack. Items set to Friends open only for friends, and public items open for anyone.'
              : 'A public stack is open to everyone signed in, so every item on it must already be public.'}{' '}
            {blockers.length === 1
              ? 'This one is not:'
              : `These ${blockers.length} are not:`}
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-5 [overflow-wrap:anywhere]">
            {blockers.slice(0, 8).map((key) => (
              <li key={key}>{nameOf(key)}</li>
            ))}
            {blockers.length > 8 && <li>and {blockers.length - 8} more</li>}
          </ul>
          <p className="mt-3 text-fg-muted">
            {isPrivate
              ? 'Open My items, set each one to Friends, then come back and switch this stack on. Items you pinned from others are already public.'
              : 'Publishing an item puts it online soon after, and you check what personal details it contains before it goes. Open My items and publish each one. Once they are published, come back and switch this stack on. Items you pinned from others are already public.'}
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Link
              to="/me"
              onClick={() => setAsking(false)}
              className={primaryButton}
            >
              Open My items
            </Link>
            <button
              type="button"
              className={secondaryButton}
              onClick={() => setAsking(false)}
            >
              Keep it private
            </button>
          </div>
        </ChatDialog>
      )}
    </>
  )
}
