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
  CategoryError,
  categoryErrorMessage,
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
export function CopyStackButton({
  stack,
  ownerUid,
}: {
  stack: PublicStack
  ownerUid?: string
}) {
  const { user, openSignIn } = useAuth()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{
    message: string
    hasLeftOut: boolean
  } | null>(null)
  const [error, setError] = useState('')

  async function copy() {
    if (!user) {
      openSignIn({ reason: 'Sign in to copy this stack.' })
      return
    }
    setBusy(true)
    setError('')
    try {
      let sourceStack = stack
      if (ownerUid) {
        const { fetchFreshProfileStack } =
          await import('@/services/profileStacks')
        const fresh = await fetchFreshProfileStack(ownerUid, stack.id)
        if (fresh.status === 'error') {
          setError('Could not read this stack from the server. Try again.')
          return
        }
        if (fresh.status === 'missing') {
          setError('This stack is not shared anymore.')
          return
        }
        sourceStack = fresh.stack
      }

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

      const rawKeys = [...new Set(sourceStack.items)].slice(0, COPY_MAX)
      const pendingSet = new Set(sourceStack.pending ?? [])
      const checked = await Promise.all(
        rawKeys.map(async (key) => {
          const parsed = parseKey(key)
          if (!parsed) return { key, parsed: null, checked: null }
          return {
            key,
            parsed,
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
      const pulledNames: string[] = []
      const unverifiedNames: string[] = []
      const notPublicNames: string[] = []

      for (const entry of checked) {
        if (!entry.parsed || !entry.checked) {
          notPublicNames.push(entry.key)
          continue
        }
        const { kind, id, result, manifest, council } = entry.checked
        const wKey = workItemKey(kind, id)
        if (result.status === 'verified') {
          readyRequests.push({
            kind,
            id,
            name: result.name,
            manifest,
            council,
          })
        } else if (result.status === 'pending') {
          waitingEntries.push({ key: wKey, seenPublic: result.seenPublic })
        } else if (result.status === 'unknown') {
          waitingEntries.push({
            key: wKey,
            seenPublic: false,
          })
        } else if (result.status === 'unverified') {
          unverifiedNames.push(result.name || id)
        } else if (result.reason === 'pulled') {
          pulledNames.push(result.name || id)
        } else {
          notPublicNames.push(result.name || id)
        }
      }

      const baseName = sourceStack.name.slice(0, MAX_CATEGORY_NAME)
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

      const copyResult =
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
          : { made: [], failed: [] }

      const failedCopyNames = copyResult.failed.map((f) => f.name)
      const hasLeftOut =
        pulledNames.length > 0 ||
        unverifiedNames.length > 0 ||
        notPublicNames.length > 0 ||
        failedCopyNames.length > 0

      setDone({
        message: formatCopyStackMessage({
          name,
          readyCount: copyResult.made.length,
          waitingCount: waitingEntries.length,
          pulledNames,
          unverifiedNames,
          notPublicNames,
          failedCopyNames,
        }),
        hasLeftOut,
      })
    } catch (caught) {
      if (caught instanceof CategoryError) {
        setError(
          categoryErrorMessage(caught.reason, 'Could not copy this stack.'),
        )
      } else if (
        typeof navigator !== 'undefined' &&
        navigator.onLine === false
      ) {
        setError('You are offline. Reconnect to copy this stack.')
      } else if (
        typeof caught === 'object' &&
        caught !== null &&
        'code' in caught
      ) {
        setError('Could not copy this stack.')
      } else {
        const message = caught instanceof Error ? caught.message : ''
        setError(message || 'Could not copy this stack.')
      }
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
        <p
          role="status"
          className={
            done.hasLeftOut
              ? 'rounded-xl border border-line bg-surface px-3 py-2 text-sm text-fg'
              : 'text-sm text-fg-muted'
          }
        >
          {done.message}{' '}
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
