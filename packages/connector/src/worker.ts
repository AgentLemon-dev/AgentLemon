/**
 * Cloudflare Worker entry point. Keep this file to the default export only:
 * the Workers runtime rejects an entry module that exports anything that is
 * not a handler.
 */
import { createConnector } from './connector'
import {
  triggerExport,
  triggerRemovalTimer,
  triggerReviews,
} from './exportTrigger'
import type { ExportTriggerEnv } from './exportTrigger'
import type { OAuthEnv } from './oauth'
import { humanCheck, type HumanCheckEnv } from './humanCheck'
import { createWake, WAKE_PATH } from './wake'

// Must match the review cron in wrangler.toml.
const REVIEW_CRON = '*/5 * * * *'

const wake = createWake()
const handle = createConnector({ wake: { path: WAKE_PATH, handle: wake } })

export default {
  fetch: (request: Request, env: OAuthEnv & HumanCheckEnv) =>
    new URL(request.url).pathname === '/human-check'
      ? humanCheck(request, env)
      : handle(request, env),
  // Runs on the cron in wrangler.toml. Never let it throw into the runtime.
  scheduled: (
    controller: ScheduledController,
    env: ExportTriggerEnv,
    ctx: ExecutionContext,
  ) => {
    // Two crons in wrangler.toml: hourly export, and the reviews every fifth
    // minute. The read alert and the account freeze only need every tenth,
    // account deletions every thirtieth.
    const time = new Date(controller.scheduledTime)
    const minute = time.getUTCMinutes()
    ctx.waitUntil(
      controller.cron === REVIEW_CRON
        ? triggerReviews(env, fetch, minute % 30 === 0, minute % 10 === 0)
        : triggerExport(env),
    )
    // Every 3 hours: is an intimate image removal request waiting?
    if (
      controller.cron === REVIEW_CRON &&
      minute === 0 &&
      time.getUTCHours() % 3 === 0
    )
      ctx.waitUntil(triggerRemovalTimer(env))
  },
}
