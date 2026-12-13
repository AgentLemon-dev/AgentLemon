import { TriangleAlert } from 'lucide-react'
import { displayAuthorHandle } from '@/lib/authorBranding'
import type { AgentManifest } from '@/types/agent'

/**
 * README 7.5: an agent from an author the registry has not confirmed gets a
 * visible warning. A Verified author gets no notice here at all: the badge
 * confirms identity and says nothing about the agent's safety.
 */
export function UnverifiedAuthorNote({ agent }: { agent: AgentManifest }) {
  if (agent.author.verified) return null
  return (
    <div
      role="note"
      className="rounded-xl border border-line warning-tint p-3 text-sm"
    >
      <p className="flex items-center gap-1.5 font-medium">
        <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
        Author not confirmed
      </p>
      <p className="mt-1 leading-relaxed">
        The registry has not confirmed who @
        {displayAuthorHandle(agent.author.handle)} is. Read the agent
        instructions below before you use this agent.
      </p>
    </div>
  )
}
