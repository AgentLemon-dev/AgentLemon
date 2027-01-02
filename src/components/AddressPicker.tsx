import { Check } from 'lucide-react'
import type { AddressStatus } from '@/lib/reservedIds'

/**
 * The web address box under "Who can see this": hidden for private items, a
 * typed address with a live availability check when shared, or fixed.
 */
export function AddressPicker({
  inputId,
  mode,
  value,
  status,
  problems,
  onChange,
  moving,
  noun = 'skill',
  prefix = '/skills/',
  checking = false,
}: {
  /** The address shown is still being looked up. */
  checking?: boolean
  noun?: 'skill' | 'agent' | 'council'
  /** The part of the address before the id, after the site name. */
  prefix?: string
  inputId: string
  mode: 'hidden' | 'pick' | 'fixed'
  value: string
  status: AddressStatus
  problems: string[]
  onChange: (id: string) => void
  moving: string | null
}) {
  if (mode === 'hidden')
    return (
      <p className="text-xs text-fg-muted">
        Private {noun}s get a hidden web address, so no name is ever taken
        {value ? (
          <>
            : <code className="break-all font-mono text-fg">{value}</code>
          </>
        ) : null}
        . When you share this {noun}, you pick its public address here.
      </p>
    )
  if (mode === 'fixed')
    return (
      <p className="text-xs text-fg-muted">
        Web address:{' '}
        <code className="break-all font-mono text-fg">
          agentlemon.dev{prefix}
          <strong>{value}</strong>
        </code>
        . It stays the same once the {noun} is shared.
      </p>
    )
  return (
    <div className="space-y-2" aria-live="polite">
      <label htmlFor={inputId} className="block text-sm font-medium text-fg">
        Public web address
      </label>
      <div className="flex min-w-0 items-center rounded-2xl border border-line bg-surface focus-within:border-accent-fg">
        <span className="shrink-0 pl-3 font-mono text-xs text-fg-muted">
          <span className="hidden sm:inline">agentlemon.dev</span>
          {prefix}
        </span>
        <input
          id={inputId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          spellCheck={false}
          autoCapitalize="none"
          className="min-h-11 w-full min-w-0 bg-transparent py-2 pr-3 font-mono text-sm text-fg outline-none"
        />
      </div>
      {status.state === 'free' && checking && problems.length === 0 && (
        <p className="text-xs text-fg-muted">Checking this address…</p>
      )}
      {status.state === 'free' && !checking && problems.length === 0 && (
        <p className="inline-flex items-center gap-1 text-xs text-fg">
          <Check aria-hidden className="h-3.5 w-3.5" /> Free. It will be yours
          alone.
        </p>
      )}
      {status.state === 'moved' && (
        <p className="text-xs text-fg">
          <code className="font-mono">{status.wanted}</code>{' '}
          {status.sample ? 'belongs to an AgentLemon sample' : 'has been used'},
          so we suggest <code className="font-mono">{status.id}</code>. Type
          over it to pick your own. Your {noun} keeps its name.
        </p>
      )}
      {status.state === 'taken' && (
        <p className="text-xs text-danger-text">
          <code className="font-mono">{status.id}</code>{' '}
          {status.sample
            ? 'belongs to an AgentLemon sample'
            : 'has already been used'}
          . Pick another web address.
        </p>
      )}
      {status.state !== 'taken' &&
        problems.map((p) => (
          <p key={p} className="text-xs text-danger-text">
            {p}
          </p>
        ))}
      {moving && (
        <p className="text-xs text-fg-muted">
          Saving moves it from <code className="font-mono">{moving}</code> to
          this address. Its stack, AI coverage and councils come along, and the
          old address is deleted.
        </p>
      )}
    </div>
  )
}
