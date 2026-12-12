/**
 * Cloudflare Worker entry point. Keep this file to the default export only:
 * the Workers runtime rejects an entry module that exports anything that is
 * not a handler.
 */
import { createConnector } from './connector'
import { triggerExport, triggerReviews } from './exportTrigger'
import type { ExportTriggerEnv } from './exportTrigger'
import type { OAuthEnv } from './oauth'

// Must match the review cron in wrangler.toml.
const REVIEW_CRON = '4,19,34,49 * * * *'

const handle = createConnector()

export default {
  fetch: (request: Request, env: OAuthEnv) => handle(request, env),
  // Runs on the cron in wrangler.toml. Never let it throw into the runtime.
  scheduled: (
    controller: ScheduledController,
    env: ExportTriggerEnv,
    ctx: ExecutionContext,
  ) => {
    // Two crons in wrangler.toml: hourly export, and the 15 minute reviews.
    ctx.waitUntil(
      controller.cron === REVIEW_CRON
        ? triggerReviews(env)
        : triggerExport(env),
    )
  },
}
