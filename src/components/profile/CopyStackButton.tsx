import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { formatCopyStackMessage } from '@/lib/copyStack'
import { parseKey } from '@/lib/profileSaves'
import type { PublicStack } from '@/lib/profileStacks'
import {
  makePrivateCopies,
  type CopyRequest,
} from '@/components/stacks/makeCopies'
import { emptyStacksDoc } from '@/lib/stacks'
import {
  addCategory,
  addWaitingItem,
  categoryNameProblem,
  MAX_CATEGORY_NAME,
  moveToCategory,
  workItemKey,
  type WorkItemKey,
} from '@/lib/workCategories'
import { Link } from '@/router/Router'
import { secondaryButton, textLink } from '../studio/parts'

/** Most copies one Copy to my stacks makes. */
const COPY_MAX = 100

/**
 * "Copy to my stacks" for someone else's public stack. Makes a new stack of
 * the visitor's own, copies verified items right away, and puts items still
 * waiting for their check on hold inside the stack.
 */
export function CopyStackButton({ stack }: { stack: PublicStack }) {
  const { user, openSignIn } = useAuth()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function copy() {
    if (!user) {
      openSignIn({ reason: 'Sign in to copy this stack.' })
      return
    }
    setBusy(true)
    setError('')
    try {
      const [
        { stackStore, workCategoryStore },
        { checkLiveItemStatus, loadLiveCheckContext },
      ] = await Promise.all([
        import('@/services/stackStore'),
        import('@/services/stackCopyStatus'),
      ])
      const [ais, categoryStore, context] = await Promise.all([
        stackStore(),
        workCategoryStore(),
        loadLiveCheckContext(),
      ])
      if (!(await ais.load()).doc) {
        try {
          await ais.create(emptyStacksDoc(new Date()))
        } catch (err) {
          if (!(await ais.load()).doc) throw err
        }
      }

      const rawKeys = stack.items.slice(0, COPY_MAX)
      const pendingSet = new Set(stack.pending ?? [])
      const checked = await Promise.all(
        rawKeys.map(async (key) => {
          const parsed = parseKey(key)
          if (!parsed) return null
          return {
            key,
            checked: await checkLiveItemStatus(parsed.kind, parsed.id, {
              inStackPending: pendingSet.has(key),
              seenPublicBefore: false,
              context,
            }),
          }
        }),
      )

      const readyRequests: CopyRequest[] = []
      const waitingEntries: { key: WorkItemKey; seenPublic: boolean }[] = []
      const unverifiedNames: string[] = []
      const unavailableNames: string[] = []
      let unnamedUnavailableCount = 0

      for (const entry of checked) {
        if (!entry) {
          unnamedUnavailableCount++
          continue
        }
        const { kind, id, result, manifest, council } = entry.checked
        const wKey = workItemKey(kind, id)
        if (result.status === 'verified') {
          readyRequests.push({ kind, id, manifest, council })
        } else if (result.status === 'pending') {
          waitingEntries.push({ key: wKey, seenPublic: result.seenPublic })
        } else if (result.status === 'unknown') {
          waitingEntries.push({
            key: wKey,
            seenPublic: false,
          })
        } else if (result.status === 'unverified') {
          unverifiedNames.push(result.name)
        } else {
          if (result.name) unavailableNames.push(result.name)
          else unnamedUnavailableCount++
        }
      }

      const baseName = stack.name.slice(0, MAX_CATEGORY_NAME)
      let name = baseName
      let target = ''
      await categoryStore.change((doc) => {
        name = baseName
        for (
          let n = 2;
          categoryNameProblem(doc, name) === 'duplicate' ||
          categoryNameProblem(doc, name) === 'reserved';
          n++
        ) {
          const suffix = ` (${n})`
          name =
            baseName.slice(0, MAX_CATEGORY_NAME - suffix.length).trimEnd() +
            suffix
        }
        let next = addCategory(doc, name, new Date())
        target = next.categories.at(-1)!.id
        for (const wait of waitingEntries)
          next = addWaitingItem(
            next,
            wait.key,
            target,
            wait.seenPublic,
            new Date(),
          )
        return next
      })

      const made =
        readyRequests.length > 0
          ? await makePrivateCopies(user, readyRequests, async (keys) => {
              await categoryStore.change((doc) =>
                keys.reduce(
                  (current, key) =>
                    moveToCategory(
                      current,
                      key as WorkItemKey,
                      target,
                      new Date(),
                    ),
                  doc,
                ),
              )
            })
          : []

      setDone(
        formatCopyStackMessage({
          name,
          readyCount: made.length,
          waitingCount: waitingEntries.length,
          unverifiedNames,
          unavailableNames,
          unnamedUnavailableCount,
        }),
      )
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : ''
      setError(message || 'Could not copy this stack.')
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
      {error && (
        <p role="alert" className="text-sm text-danger-text">
          {error}
        </p>
      )}
    </div>
  )
}
