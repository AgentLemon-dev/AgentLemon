import { cn } from '../ui'

/** "AgentLemon" in the top bar: the theme font, 600, 18px, -0.02em. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'text-[18px] leading-none font-semibold tracking-[-0.02em] text-fg',
        className,
      )}
    >
      AgentLemon
    </span>
  )
}
