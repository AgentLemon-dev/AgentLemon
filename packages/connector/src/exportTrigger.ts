/**
 * Hourly export trigger (README section 7.6). A Workers cron trigger asks
 * GitHub to run the CI workflow with `scheduled=true`, because GitHub's own
 * hourly schedule fires only about every eight hours. The token is an
 * operator secret set in Cloudflare. Without it this does nothing.
 *
 * Stateless by design: no binding, no stored result, and nothing logged
 * except a status code. Never log the token or a response body.
 */
type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export interface ExportTriggerEnv {
  GITHUB_DISPATCH_TOKEN?: string
  GITHUB_REPO?: string
  [key: string]: unknown
}

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/

export async function triggerExport(
  env: ExportTriggerEnv,
  fetcher: Fetch = fetch,
): Promise<void> {
  await dispatch(env, 'ci.yml', { scheduled: 'true' }, fetcher)
}

/**
 * Safety review cron: the same trigger for the two workflows that screen
 * public items, which GitHub's own schedule also fires only now and then.
 * Both run every fifth minute and take no inputs. A newly public item does not
 * wait for this: the site starts the review itself (wake.ts). The timed run
 * covers a start that failed, and items still waiting for their check.
 *
 * `deletions` (every thirtieth minute) also starts the account deletion job.
 * That one names its inputs because the workflow defaults a dispatched run to
 * a dry run. The Worker cannot see whether a request is waiting: it has no
 * database access, and the job itself ends quickly when there is none.
 * The same tick starts the check of Enterprise DNS codes, which has no inputs.
 *
 * Every tenth minute (`tenth`) the read alert and the account freeze job start.
 * The freeze button starts its job itself, so this run only covers a miss.
 */
export async function triggerReviews(
  env: ExportTriggerEnv,
  fetcher: Fetch = fetch,
  deletions = false,
  tenth = false,
): Promise<void> {
  await dispatch(env, 'safety-review.yml', undefined, fetcher)
  await dispatch(env, 'safety-watch.yml', undefined, fetcher)
  if (deletions) {
    await dispatch(
      env,
      'account-deletion.yml',
      { dry_run: 'false', sweep: 'false' },
      fetcher,
    )
    await dispatch(env, 'enterprise-verification.yml', undefined, fetcher)
  }
  if (tenth) {
    await dispatch(env, 'account-freeze.yml', undefined, fetcher)
    await dispatch(env, 'abuse-watch.yml', undefined, fetcher)
  }
}

/** Starts one workflow. True when GitHub accepted it. */
export async function dispatch(
  env: ExportTriggerEnv,
  workflow: string,
  inputs: Record<string, string> | undefined,
  fetcher: Fetch,
): Promise<boolean> {
  const token = env.GITHUB_DISPATCH_TOKEN
  if (typeof token !== 'string' || token === '') return false

  const repo = env.GITHUB_REPO
  if (typeof repo !== 'string' || !REPO_PATTERN.test(repo)) {
    console.error('Trigger skipped: GITHUB_REPO is not set correctly')
    return false
  }

  try {
    const response = await fetcher(
      `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'agentlemon-connector',
          'Content-Type': 'application/json',
        },
        // Workers reject 'error'; a test forbids it.
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify(
          inputs ? { ref: 'main', inputs } : { ref: 'main' },
        ),
      },
    )
    await response.body?.cancel()
    if (response.status !== 204) {
      console.error(
        `Trigger failed for ${workflow}: GitHub returned ${response.status}`,
      )
    }
    return response.status === 204
  } catch {
    console.error(
      `Trigger failed for ${workflow}: the request did not complete`,
    )
    return false
  }
}
