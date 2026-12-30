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
  /** Where the removal request alert runs, out of public sight. */
  GITHUB_PRIVATE_REPO?: string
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

const REMOVAL_WORKFLOW = 'removal-requests.yml'
/**
 * Most starts a day by the report form. The private repository has limited free
 * minutes, and the timer still mails whatever comes in above this.
 */
export const REMOVAL_STARTS_A_DAY = 20

/**
 * Starts the job that emails the owners while an intimate image removal request
 * waits. It runs in the private backups repository, whose README explains it:
 * here, the run itself would show the public that a request came in. The timer
 * tries three times, because this one must not be missed.
 */
export async function triggerRemovalTimer(
  env: ExportTriggerEnv,
  fetcher: Fetch = fetch,
  sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
): Promise<boolean> {
  for (const wait of [0, 20_000, 60_000]) {
    if (wait) await sleep(wait)
    if (await startRemovalCheck(env, 'timer', fetcher)) return true
  }
  return false
}

/** The same job, for a request that was just sent. False above the day's cap. */
export async function triggerRemovalForm(
  env: ExportTriggerEnv,
  fetcher: Fetch,
  now: number,
): Promise<boolean> {
  // GitHub's own list is the count: this Worker stores nothing, and each of its
  // instances only knows its own starts.
  const since = new Date(now - 24 * 60 * 60 * 1000).toISOString()
  const response = await fetcher(
    `https://api.github.com/repos/${env.GITHUB_PRIVATE_REPO}/actions/workflows/${REMOVAL_WORKFLOW}/runs?event=workflow_dispatch&per_page=100&created=${encodeURIComponent(`>=${since}`)}`,
    {
      headers: githubHeaders(env.GITHUB_DISPATCH_TOKEN ?? ''),
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    },
  )
  if (!response.ok) throw new Error('The runs could not be counted')
  const { workflow_runs: runs } = (await response.json()) as {
    workflow_runs: { display_title: string }[]
  }
  const starts = runs.filter((run) => run.display_title.endsWith('(form)'))
  if (starts.length >= REMOVAL_STARTS_A_DAY) return false
  if (!(await startRemovalCheck(env, 'form', fetcher)))
    throw new Error('GitHub did not start the check')
  return true
}

const startRemovalCheck = (
  env: ExportTriggerEnv,
  from: 'form' | 'timer',
  fetcher: Fetch,
) =>
  dispatch(
    { ...env, GITHUB_REPO: env.GITHUB_PRIVATE_REPO },
    REMOVAL_WORKFLOW,
    { from },
    fetcher,
  )

const githubHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'agentlemon-connector',
})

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
          ...githubHeaders(token),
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
