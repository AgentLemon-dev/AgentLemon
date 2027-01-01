import { cn } from '../ui'
import { sharedStackId } from '@/lib/profileStacks'
import type { WorkCategory } from '@/lib/workCategories'
import type { StackSharing } from './usePublicStacks'
import { useStackNameVerdict } from './useStackNameVerdict'

export function StackShareSwitch({
  stack,
  sharing,
  onShare,
}: {
  stack: WorkCategory
  sharing: StackSharing
  onShare?: (id: string) => void
}) {
  const on = sharing.isPublic(stack.id)
  const verdict = useStackNameVerdict(sharedStackId(stack.id), stack.name, on)
  return (
    <>
      <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
        <span className="text-sm font-medium text-fg">
          {on
            ? sharing.privacy
              ? 'Shared with followers'
              : 'Public on your profile'
            : sharing.companyOff
              ? 'Sharing is off for your company'
              : 'Private'}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={`Show ${stack.name} on your profile`}
          disabled={
            !sharing.ready ||
            sharing.busy ||
            (!on && (!!verdict || sharing.companyOff))
          }
          onClick={() => onShare?.(stack.id)}
          className={cn(
            'relative h-7 w-12 shrink-0 rounded-full border-2 border-fg transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg disabled:opacity-50',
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
      {verdict && (
        <p role="status" className="mt-2 text-sm text-danger-text">
          {verdict.reasons.find((reason) => reason.why)?.why ??
            'The automatic review could not approve this name.'}{' '}
          Rename this stack to share it.
        </p>
      )}
    </>
  )
}
