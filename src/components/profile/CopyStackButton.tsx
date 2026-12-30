import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { loadCatalog } from '@/lib/publicCatalog'
import { planStackCopy } from '@/lib/copyStack'
import type { PublicStack } from '@/lib/profileStacks'
import { makeCopiesInStacks } from '@/components/stacks/makeCopies'
import { addStack, APP_DEFAULTS } from '@/lib/stacks'
import { Link } from '@/router/Router'
import { secondaryButton, textLink } from '../studio/parts'

/** Most copies one Copy to my stacks makes. */
const COPY_MAX = 100

/**
 * "Copy to my stacks" for someone else's public stack. Makes a new stack of
 * the visitor's own and pins the stack's public items to it, credited to their
 * authors. Needs stacks to be set up already.
 */
export function CopyStackButton({ stack }: { stack: PublicStack }) {
  const { user, openSignIn } = useAuth()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [needsSetup, setNeedsSetup] = useState(false)

  async function copy() {
    if (!user) {
      openSignIn({ reason: 'Sign in to copy this stack.' })
      return
    }
    setBusy(true)
    setError('')
    setNeedsSetup(false)
    try {
      const plan = planStackCopy(stack, await loadCatalog())
      const { stackStore } = await import('@/services/stackStore')
      let createdId = ''
      await (
        await stackStore()
      ).change((doc) => {
        const result = addStack(
          doc,
          {
            name: plan.name,
            app: stack.app,
            color: stack.color,
            capabilities: [...APP_DEFAULTS[stack.app].capabilities],
          },
          { mode: 'empty' },
          [],
          new Date(),
        )
        createdId = result.stack.id
        return result.doc
      })
      const { publicCouncils } = await import('@/services/councilPublic')
      const councils: { kind: 'council'; id: string }[] = []
      for (const id of plan.councils)
        await publicCouncils.get(id).then(
          () => councils.push({ kind: 'council', id }),
          () => {},
        )
      const wanted = [...plan.items, ...councils].slice(0, COPY_MAX)
      const made = await makeCopiesInStacks(user, wanted, [createdId])
      const skipped =
        plan.items.length +
        plan.councils.length +
        plan.unavailable -
        made.length
      setDone(
        `Copied as "${plan.name}" with ${made.length} of your own ${made.length === 1 ? 'copy' : 'copies'}.` +
          (skipped > 0
            ? ` ${skipped} could not be copied (no longer public).`
            : ''),
      )
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : ''
      if (/Set up stacks/.test(message)) setNeedsSetup(true)
      else setError(message || 'Could not copy this stack.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        className={secondaryButton}
        disabled={busy || done !== null}
        onClick={() => void copy()}
      >
        {done ? (
          <Check className="size-4" aria-hidden="true" />
        ) : (
          <Copy className="size-4" aria-hidden="true" />
        )}
        {done ? 'Copied' : busy ? 'Copying…' : 'Copy to my stacks'}
      </button>
      {done && (
        <p role="status" className="text-sm text-fg-muted">
          {done}{' '}
          <Link to="/stacks" className={textLink}>
            Open your stacks
          </Link>
        </p>
      )}
      {needsSetup && (
        <p role="alert" className="text-sm text-fg-muted">
          You have no stacks yet.{' '}
          <Link to="/stacks" className={textLink}>
            Set up stacks
          </Link>{' '}
          first, then copy this one.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
      )}
    </div>
  )
}
