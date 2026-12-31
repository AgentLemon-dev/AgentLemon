/**
 * Starts a job the moment there is work for it, so the timer in worker.ts can
 * run less often (docs/SAFETY_REVIEW.md). The site calls `POST /wake` right
 * after an author makes an item public, someone shares or renames a public
 * stack, an admin changes a freeze or decides on an item, or anyone sends an intimate image removal
 * request, signed in or not.
 *
 * It decides nothing about the item: the job still finds, checks and publishes
 * it exactly as a timed run does. The caller's own sign-in reads the record, so
 * the security rules say what they may ask about, and a run starts only for a
 * record that really waits and was written in the last two minutes. Nothing is
 * stored, and neither the sign-in nor the record is logged. If any of this
 * fails, the timer picks the work up.
 */
import { dispatch, triggerRemovalForm } from './exportTrigger'
import type { ExportTriggerEnv } from './exportTrigger'
import { firestore } from './firebase'
import type { Fetch } from './firebase'
import { boundedText } from './oauth'
import { decode64url } from './tokens'

export const WAKE_PATH = '/wake'
export const FRESH_MS = 2 * 60 * 1000
const COLLECTIONS: Record<string, string> = {
  agent: 'agents',
  skill: 'skills',
  council: 'councils',
}
const ID = /^[a-z0-9][a-z0-9-]{0,127}$/
const REMEMBERED = 500
/** One account starts the review at most this often. */
export const ACCOUNT_GAP_MS = 25 * 1000
/** And at most this often an hour, so it cannot use up everyone's starts. */
export const ACCOUNT_HOURLY_STARTS = 12
/**
 * Most review starts an hour, all accounts together, per Worker instance. The
 * same GitHub token starts every timed job, so no visitor may use it up. Above
 * this the timer does the work. The admins' freeze start is not counted.
 */
export const HOURLY_STARTS = 60
/** Tries for one removal request, as many as the site makes. */
export const REMOVAL_TRIES = 3
/**
 * And for all of them together, an hour per Worker instance. A refused start
 * costs GitHub calls too, and the same token starts every timed job.
 */
export const REMOVAL_HOURLY_TRIES = 30
const HOUR_MS = 60 * 60 * 1000

export interface WakeOptions {
  fetcher?: Fetch
  now?: () => number
  project?: string
}

/** What a token claims. Trust it only after Firestore accepted the token. */
function claims(token: string): { uid: string; confirmed: boolean } | null {
  try {
    const payload = JSON.parse(
      new TextDecoder().decode(decode64url(token.split('.')[1] ?? '')),
    ) as { sub?: unknown; email_verified?: unknown }
    return typeof payload.sub === 'string' &&
      /^[A-Za-z0-9_-]{1,128}$/.test(payload.sub)
      ? { uid: payload.sub, confirmed: payload.email_verified === true }
      : null
  } catch {
    return null
  }
}

export function createWake(options: WakeOptions = {}) {
  const fetcher: Fetch =
    options.fetcher ?? ((input, init) => fetch(input, init))
  const now = options.now ?? Date.now
  // One start per saved change, so repeating the call does not start more runs.
  const started = new Set<string>()
  const byAccount = new Map<string, number[]>()
  let recent: number[] = []

  /** False when this account, or everyone together, started too many. */
  function mayStart(uid: string): boolean {
    const at = now()
    const lastHour = (times: number[]) =>
      times.filter((time) => at - time < HOUR_MS)
    recent = lastHour(recent)
    // Never more accounts here than starts in the last hour.
    for (const [key, times] of byAccount) {
      const kept = lastHour(times)
      if (kept.length) byAccount.set(key, kept)
      else byAccount.delete(key)
    }
    const own = byAccount.get(uid) ?? []
    if (
      recent.length >= HOURLY_STARTS ||
      own.length >= ACCOUNT_HOURLY_STARTS ||
      at - (own.at(-1) ?? -Infinity) < ACCOUNT_GAP_MS
    )
      return false
    byAccount.set(uid, [...own, at])
    recent.push(at)
    return true
  }

  const removalTries = new Map<string, number>()
  let removalTimes: number[] = []
  function mayTryRemoval(change: string): boolean {
    const at = now()
    removalTimes = removalTimes.filter((time) => at - time < HOUR_MS)
    const tries = removalTries.get(change) ?? 0
    if (tries >= REMOVAL_TRIES || removalTimes.length >= REMOVAL_HOURLY_TRIES)
      return false
    if (removalTries.size >= REMEMBERED) removalTries.clear()
    removalTries.set(change, tries + 1)
    removalTimes.push(at)
    return true
  }

  /**
   * An intimate image removal request was sent, maybe by someone signed out. The
   * security rules update the sender's hourly count only together with a real
   * request, and let the sender read it, so a fresh count proves there is one.
   * Nothing about the request is read or passed on.
   */
  async function removal(
    env: ExportTriggerEnv,
    token: string | null,
    uid: string,
  ): Promise<boolean> {
    const path = `content_report_rate_limits/${uid}_intimate`
    const found = await firestore(fetcher, token, options.project).getFields(
      path,
      ['count'],
    )
    if (!found || now() - Date.parse(found.updateTime) >= FRESH_MS) return false
    const change = `${path}@${found.updateTime}`
    if (started.has(change) || !mayTryRemoval(change)) return false
    if (started.size >= REMEMBERED) started.clear()
    started.add(change)
    try {
      return await triggerRemovalForm(env, fetcher, now())
    } catch (error) {
      // May be asked for again.
      started.delete(change)
      throw error
    }
  }

  return async function wake(
    request: Request,
    env: ExportTriggerEnv,
  ): Promise<Response> {
    const answer = (status: number, woken = false) =>
      Response.json(
        { woken },
        { status, headers: { 'Cache-Control': 'no-store' } },
      )
    if (request.method !== 'POST') return answer(405)
    const token = /^Bearer ([\w.-]{1,8192})$/.exec(
      request.headers.get('Authorization') ?? '',
    )?.[1]
    let input: { kind?: unknown; id?: unknown } | null
    try {
      input = JSON.parse(await boundedText(request.body, 1024))
    } catch {
      return answer(400)
    }
    if (input?.kind === 'removal') {
      const uid = token ? claims(token)?.uid : 'anonymous'
      if (!uid) return answer(401)
      try {
        return answer(200, await removal(env, token ?? null, uid))
      } catch {
        // The site tries again, and the timer covers it.
        return answer(502)
      }
    }
    if (!token) return answer(401)
    const caller = claims(token)
    if (!caller) return answer(401)
    const { uid } = caller
    const db = firestore(fetcher, token, options.project)
    try {
      if (input?.kind === 'freeze') {
        if (!(await db.getFields(`admins/${uid}`, ['role']))) return answer(403)
        const woken = await dispatch(
          env,
          'account-freeze.yml',
          undefined,
          fetcher,
        )
        return answer(woken ? 200 : 502, woken)
      }
      // A reviewer changed what is public: run the export (ci.yml).
      if (input?.kind === 'export') {
        if (!(await db.getFields(`admins/${uid}`, ['role']))) return answer(403)
        const woken = await dispatch(
          env,
          'ci.yml',
          { scheduled: 'true' },
          fetcher,
        )
        return answer(woken ? 200 : 502, woken)
      }
      // Called only after Firestore accepted the token for a read. One start
      // per saved change. A start GitHub refused may be asked for again.
      const review = async (change: string) => {
        if (started.has(change)) return answer(200)
        if (!mayStart(uid)) return answer(429)
        if (started.size >= REMEMBERED) started.clear()
        started.add(change)
        const woken = await dispatch(
          env,
          input?.kind === 'picture'
            ? 'profile-pictures.yml'
            : 'safety-review.yml',
          undefined,
          fetcher,
        )
        if (!woken) {
          started.delete(change)
          byAccount.get(uid)?.pop()
        }
        return answer(woken ? 200 : 502, woken)
      }
      const fresh = (updateTime: string) =>
        now() - Date.parse(updateTime) < FRESH_MS
      if (input?.kind === 'picture') {
        if (input.id === 'admin') {
          if (!(await db.getFields(`admins/${uid}`, ['role'])))
            return answer(403)
          return review(`pictures/admin/${uid}/${Math.floor(now() / 30000)}`)
        }
        const path =
          input.id === 'photo' || input.id === 'banner'
            ? `picture_images/${uid}_${input.id}`
            : input.id === 'wipe'
              ? `picture_wipes/${uid}`
              : `picture_jobs/${uid}`
        const found = await db.getFields(path, ['state', 'removed', 'at'])
        return found &&
          fresh(found.updateTime) &&
          (found.fields.removed === true ||
            ['pending', 'cancel'].includes(String(found.fields.state)) ||
            input.id === 'wipe')
          ? await review(`${path}@${found.updateTime}`)
          : answer(200)
      }
      if (input?.kind === 'stack') {
        // The same workflow reads new public stack names (stackReview.ts).
        if (!caller.confirmed) return answer(403)
        const path = `profile_stacks/${uid}`
        const found = await db.getFields(path, ['stacks'])
        const { stacks } = found?.fields ?? {}
        return found &&
          Array.isArray(stacks) &&
          stacks.length > 0 &&
          fresh(found.updateTime)
          ? await review(`${path}@${found.updateTime}`)
          : answer(200)
      }
      const kind = typeof input?.kind === 'string' ? input.kind : ''
      const id = input?.id
      if (
        !Object.hasOwn(COLLECTIONS, kind) ||
        typeof id !== 'string' ||
        !ID.test(id)
      )
        return answer(400)
      // A new item waits in its own record; an edit of a live one waits apart.
      for (const path of [
        `${COLLECTIONS[kind]}/${id}`,
        `${kind}_edits/${id}`,
      ]) {
        const found = await db.getFields(path, ['visibility', 'review_status'])
        if (!found) continue
        const { visibility, review_status } = found.fields
        if (
          visibility !== 'public' ||
          review_status !== 'pending' ||
          !fresh(found.updateTime)
        )
          continue
        return await review(`${path}@${found.updateTime}`)
      }
      return answer(200)
    } catch {
      // Not allowed to read it, or Firestore did not answer: the timer covers it.
      return answer(403)
    }
  }
}
