/**
 * Starts a job the moment there is work for it, so the timer in worker.ts can
 * run less often (docs/SAFETY_REVIEW.md). The site calls `POST /wake` right
 * after an author makes an item public, someone shares or renames a public
 * stack, or an admin changes a freeze.
 *
 * It decides nothing about the item: the job still finds, checks and publishes
 * it exactly as a timed run does. The caller's own sign-in reads the record, so
 * the security rules say what they may ask about, and a run starts only for a
 * record that really waits and was written in the last two minutes. Nothing is
 * stored, and neither the sign-in nor the record is logged. If any of this
 * fails, the timer picks the work up.
 */
import { dispatch } from './exportTrigger'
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

export interface WakeOptions {
  fetcher?: Fetch
  now?: () => number
  project?: string
}

/** The account id a token claims. Firestore checks the token itself. */
function claimedUid(token: string): string | null {
  try {
    const payload = JSON.parse(
      new TextDecoder().decode(decode64url(token.split('.')[1] ?? '')),
    ) as { sub?: unknown }
    return typeof payload.sub === 'string' &&
      /^[A-Za-z0-9_-]{1,128}$/.test(payload.sub)
      ? payload.sub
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
    if (!token) return answer(401)
    let input: { kind?: unknown; id?: unknown } | null
    try {
      input = JSON.parse(await boundedText(request.body, 1024))
    } catch {
      return answer(400)
    }
    const db = firestore(fetcher, token, options.project)
    try {
      if (input?.kind === 'freeze') {
        const uid = claimedUid(token)
        if (!uid || !(await db.getFields(`admins/${uid}`, ['role'])))
          return answer(403)
        const woken = await dispatch(
          env,
          'account-freeze.yml',
          undefined,
          fetcher,
        )
        return answer(woken ? 200 : 502, woken)
      }
      // One start per saved change. A refused start may be asked for again.
      const review = async (change: string) => {
        if (started.has(change)) return answer(200)
        if (started.size >= REMEMBERED) started.clear()
        started.add(change)
        const woken = await dispatch(
          env,
          'safety-review.yml',
          undefined,
          fetcher,
        )
        if (!woken) started.delete(change)
        return answer(woken ? 200 : 502, woken)
      }
      const fresh = (updateTime: string) =>
        now() - Date.parse(updateTime) < FRESH_MS
      if (input?.kind === 'stack') {
        // The same workflow reads new public stack names (stackReview.ts).
        const uid = claimedUid(token)
        if (!uid) return answer(403)
        const path = `profile_stacks/${uid}`
        const found = await db.getFields(path, ['updated_at'])
        return found && fresh(found.updateTime)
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
