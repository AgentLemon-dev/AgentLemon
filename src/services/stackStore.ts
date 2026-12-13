/**
 * Stacks storage (ST-2). Two owner-only documents per user:
 * `users/{uid}/private/stacks` and `users/{uid}/private/stack_activity`.
 * See docs/STACKS.md section 2.
 *
 * Every change runs in a transaction on the server copy, so a connector save
 * that placed an item a moment ago is never overwritten by a stale page.
 */
import type { Firestore } from 'firebase/firestore'
import {
  deleteDoc,
  doc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  type DocumentSnapshot,
} from 'firebase/firestore'
import {
  appendActivity,
  emptyActivity,
  MAX_ACTIVITY,
  validateStackActivity,
  validateStacksDoc,
} from '../lib/stacks'
import { emptyPins, readStackPins, type StackPinsDoc } from '../lib/stackPins'
import {
  emptyWorkCategories,
  readWorkCategories,
  type WorkCategoriesDoc,
} from '../lib/workCategories'
import type { ActivityEvent, StackActivityDoc, StacksDoc } from '../types/stack'

export type StackChange = (doc: StacksDoc) => StacksDoc

function checked(doc: StacksDoc): StacksDoc {
  const result = validateStacksDoc(doc)
  if (!result.ok)
    throw new Error(
      `Stacks could not be saved: ${result.issues[0].path} ${result.issues[0].message}`,
    )
  return result.value
}

function readActivity(value: unknown): StackActivityDoc | null {
  if (value === undefined) return null
  const result = validateStackActivity(value)
  // A damaged log is replaced rather than blocking every move.
  if (!result.ok) return null
  // The connector appends without reading, so a stored log can hold up to
  // 400 events; readers and full rewrites keep the newest 300.
  return { ...result.value, events: result.value.events.slice(-MAX_ACTIVITY) }
}

function readStacks(snapshot: DocumentSnapshot): StacksDoc | null {
  if (!snapshot.exists()) return null
  const result = validateStacksDoc(snapshot.data())
  if (!result.ok)
    throw new Error(
      'Your stacks could not be read. Reload the page, or delete them in Settings to start again.',
    )
  return result.value
}

/** What a stacks listener reports, each time either document changes. */
export interface StacksSnapshot {
  /** Null when the document does not exist yet. */
  doc: StacksDoc | null
  activity: StackActivityDoc | null
  /**
   * True once both documents have come from the server and the client is
   * still connected. False while Firestore is serving its own cache, which
   * is what happens when the network drops.
   */
  fromServer: boolean
}

export function createStackStore(db: Firestore, uid: string) {
  const stacksRef = () => doc(db, 'users', uid, 'private', 'stacks')
  const activityRef = () => doc(db, 'users', uid, 'private', 'stack_activity')

  return {
    /** Both documents. Either is null when it does not exist yet. */
    async load(): Promise<{
      doc: StacksDoc | null
      activity: StackActivityDoc | null
    }> {
      const [stacks, activity] = await Promise.all([
        getDocFromServer(stacksRef()),
        getDocFromServer(activityRef()),
      ])
      return {
        doc: readStacks(stacks),
        activity: activity.exists() ? readActivity(activity.data()) : null,
      }
    },

    /**
     * Listen to both documents. `onChange` runs once both have answered and
     * again on every change (including the connection dropping or coming
     * back, through `fromServer`). `onError` runs at most once; the listeners
     * are gone by then. Returns the function that stops listening.
     */
    subscribe(
      onChange: (snapshot: StacksSnapshot) => void,
      onError: (error: Error) => void,
    ): () => void {
      let stacks: DocumentSnapshot | undefined
      let activity: DocumentSnapshot | undefined
      let stopped = false
      const stops: (() => void)[] = []
      const stop = () => {
        stopped = true
        for (const unsubscribe of stops.splice(0)) unsubscribe()
      }
      const fail = (error: unknown) => {
        if (stopped) return
        stop()
        onError(error instanceof Error ? error : new Error(String(error)))
      }
      const emit = () => {
        if (stopped || !stacks || !activity) return
        let parsed: StacksDoc | null
        try {
          parsed = readStacks(stacks)
        } catch (error) {
          return fail(error)
        }
        onChange({
          doc: parsed,
          activity: activity.exists() ? readActivity(activity.data()) : null,
          fromServer:
            !stacks.metadata.fromCache && !activity.metadata.fromCache,
        })
      }
      const options = { includeMetadataChanges: true }
      stops.push(
        onSnapshot(
          stacksRef(),
          options,
          (snapshot) => {
            stacks = snapshot
            emit()
          },
          fail,
        ),
        onSnapshot(
          activityRef(),
          options,
          (snapshot) => {
            activity = snapshot
            emit()
          },
          fail,
        ),
      )
      return stop
    },

    /** Create the document (first run). Fails if one already exists. */
    async create(next: StacksDoc): Promise<StacksDoc> {
      const value = checked(next)
      await runTransaction(db, async (tx) => {
        const current = await tx.get(stacksRef())
        if (current.exists()) throw new Error('Your stacks already exist.')
        tx.set(stacksRef(), value)
      })
      return value
    },

    /**
     * Apply a change to the server copy and, optionally, log events in the
     * same transaction. Returns the saved document.
     */
    async change(
      change: StackChange,
      events: readonly Omit<ActivityEvent, 'at'>[] = [],
      now = () => new Date().toISOString(),
    ): Promise<{ doc: StacksDoc; activity: StackActivityDoc | null }> {
      return runTransaction(db, async (tx) => {
        const [current, log] = await Promise.all([
          tx.get(stacksRef()),
          events.length ? tx.get(activityRef()) : Promise.resolve(null),
        ])
        if (!current.exists())
          throw new Error('Set up stacks before changing them.')
        const base = validateStacksDoc(current.data())
        if (!base.ok) throw new Error('Your stacks could not be read.')
        const next = checked({ ...change(base.value), updated_at: now() })
        tx.set(stacksRef(), next)
        let activity: StackActivityDoc | null = null
        if (events.length) {
          activity = log?.exists() ? readActivity(log.data()) : null
          for (const event of events)
            activity = appendActivity(activity, { ...event, at: now() })
          tx.set(activityRef(), activity!)
        }
        return { doc: next, activity }
      })
    },

    /** Remove every event (Settings, "Clear activity"). */
    async clearActivity(now = new Date()): Promise<StackActivityDoc> {
      const empty = emptyActivity(now)
      await runTransaction(db, async (tx) => {
        tx.set(activityRef(), empty)
      })
      return empty
    },

    /** Delete stacks and their activity (Settings, start again). */
    async deleteAll(): Promise<void> {
      await Promise.all([deleteDoc(stacksRef()), deleteDoc(activityRef())])
    },
  }
}

export type StackStore = ReturnType<typeof createStackStore>

/**
 * Pinned public items: `users/{uid}/private/stack_pins`, owner-only. Each
 * change runs in a transaction so two tabs never overwrite each other.
 */
export function createStackPinStore(db: Firestore, uid: string) {
  const ref = () => doc(db, 'users', uid, 'private', 'stack_pins')
  return {
    async load(): Promise<StackPinsDoc> {
      const snapshot = await getDocFromServer(ref())
      if (!snapshot.exists()) return emptyPins(new Date())
      const parsed = readStackPins(snapshot.data())
      if (!parsed) throw new Error('Your pinned items could not be read.')
      return parsed
    },
    async change(
      change: (doc: StackPinsDoc) => StackPinsDoc,
    ): Promise<StackPinsDoc> {
      return runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref())
        const current = snapshot.exists()
          ? readStackPins(snapshot.data())
          : emptyPins(new Date())
        if (!current) throw new Error('Your pinned items could not be read.')
        const next = change(current)
        if (!readStackPins(next))
          throw new Error('Your pinned items could not be saved.')
        transaction.set(ref(), next)
        return next
      })
    },
  }
}

/** The signed-in user's pin store, loading Firebase on first use. */
export async function stackPinStore() {
  const { getFirebaseServices } = await import('../lib/firebase')
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  if (!auth.currentUser) throw new Error('Sign in to pin items.')
  return createStackPinStore(db, auth.currentUser.uid)
}

/**
 * Work categories: `users/{uid}/private/work_categories`, owner-only. A
 * missing document is an empty one and is created by the first edit. An
 * unreadable document throws; it is never treated as empty, so a bad read can
 * never be saved over the user's categories.
 */
export function createWorkCategoryStore(db: Firestore, uid: string) {
  const ref = () => doc(db, 'users', uid, 'private', 'work_categories')
  const unreadable = 'Your work categories could not be read.'
  return {
    async load(): Promise<WorkCategoriesDoc> {
      const snapshot = await getDocFromServer(ref())
      if (!snapshot.exists()) return emptyWorkCategories(new Date())
      const parsed = readWorkCategories(snapshot.data())
      if (!parsed) throw new Error(unreadable)
      return parsed
    },
    async change(
      change: (doc: WorkCategoriesDoc) => WorkCategoriesDoc,
    ): Promise<WorkCategoriesDoc> {
      return runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(ref())
        const current = snapshot.exists()
          ? readWorkCategories(snapshot.data())
          : emptyWorkCategories(new Date())
        if (!current) throw new Error(unreadable)
        const next = change(current)
        if (!readWorkCategories(next))
          throw new Error('Your work categories could not be saved.')
        transaction.set(ref(), next)
        return next
      })
    },
  }
}

/** The signed-in user's work category store, loading Firebase on first use. */
export async function workCategoryStore() {
  const { getFirebaseServices } = await import('../lib/firebase')
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  if (!auth.currentUser) throw new Error('Sign in to use work categories.')
  return createWorkCategoryStore(db, auth.currentUser.uid)
}

/**
 * Optimistic change: show `change(local)` at once through `show`, write it,
 * then show the server's result. On a write error, show `local` again and
 * rethrow so the caller can say what failed.
 */
export async function optimisticChange(
  store: Pick<StackStore, 'change'>,
  local: StacksDoc,
  change: StackChange,
  show: (doc: StacksDoc, activity?: StackActivityDoc | null) => void,
  events: readonly Omit<ActivityEvent, 'at'>[] = [],
): Promise<StacksDoc> {
  show(change(local))
  try {
    const saved = await store.change(change, events)
    show(saved.doc, saved.activity)
    return saved.doc
  } catch (error) {
    show(local)
    throw error
  }
}

/** The signed-in user's store, loading Firebase on first use. */
export async function stackStore(): Promise<StackStore> {
  const { getFirebaseServices } = await import('../lib/firebase')
  const { db, auth } = getFirebaseServices()
  await auth.authStateReady()
  if (!auth.currentUser) throw new Error('Sign in to use stacks.')
  return createStackStore(db, auth.currentUser.uid)
}
