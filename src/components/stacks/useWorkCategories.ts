import { useCallback, useEffect, useRef, useState } from 'react'
import { CategoryError, type WorkCategoriesDoc } from '@/lib/workCategories'

export type WorkCategoriesState =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; doc: WorkCategoriesDoc }

const reasons: Record<string, string> = {
  blank: 'Enter a name.',
  too_long: 'Use 36 characters or fewer.',
  reserved: 'That name is reserved for Stacks.',
  duplicate: 'You already have a stack with that name.',
  limit: 'You have reached the limit. Delete a stack first.',
  missing: 'That stack no longer exists.',
  changed:
    'An item moved or was hidden in another tab. Reload Stacks and try again.',
  hide_limit:
    'Your Stacks assignments are full. Show a hidden item or move another item to No stack, then try again.',
  hide_address: 'This item’s address is too long to hide.',
}

/** Loads `work_categories` once and applies edits through a transaction. */
export function useWorkCategories(uid: string | null) {
  const [state, setState] = useState<WorkCategoriesState>({ status: 'loading' })
  const [problem, setProblem] = useState('')
  const request = useRef(0)

  const load = useCallback(async () => {
    const mine = ++request.current
    setState({ status: 'loading' })
    try {
      const { workCategoryStore } = await import('@/services/stackStore')
      const doc = await (await workCategoryStore()).load()
      if (request.current === mine) setState({ status: 'ready', doc })
    } catch {
      if (request.current === mine)
        setState({
          status: 'error',
          error: 'Your stacks could not be loaded.',
        })
    }
  }, [])

  // Reload when the account changes; nothing from one account is kept for another.
  useEffect(() => {
    void load()
    return () => {
      request.current += 1
    }
  }, [load, uid])

  /** Returns true when the change was saved. Offline or rejected: nothing changes. */
  async function change(
    edit: (doc: WorkCategoriesDoc) => WorkCategoriesDoc,
  ): Promise<boolean> {
    setProblem('')
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setProblem('You are offline. Reconnect to change stacks.')
      return false
    }
    try {
      const { workCategoryStore } = await import('@/services/stackStore')
      const saved = await (await workCategoryStore()).change(edit)
      setState({ status: 'ready', doc: saved })
      return true
    } catch (failure) {
      setProblem(
        failure instanceof CategoryError
          ? (reasons[failure.reason] ?? 'That change could not be made.')
          : 'That change could not be saved. Nothing was changed.',
      )
      return false
    }
  }

  const applyDoc = useCallback((doc: WorkCategoriesDoc) => {
    setState({ status: 'ready', doc })
  }, [])

  return {
    state,
    problem,
    clearProblem: () => setProblem(''),
    change,
    applyDoc,
    reload: load,
  }
}

export function categoryProblemText(reason: string): string {
  return reasons[reason] ?? 'That name cannot be used.'
}
