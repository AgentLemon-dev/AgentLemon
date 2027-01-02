import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'

const repository = 'AgentLemon-dev/AgentLemon'
const repositoryId = 1454546329
const jobName = 'Build labelled practice change'
const workflowPath = '.github/workflows/practice-build.yml'

export function eligibleRun(run) {
  return (
    run.event === 'pull_request' &&
    run.repository?.id === repositoryId &&
    run.head_repository?.id === repositoryId &&
    run.path?.split('@')[0] === workflowPath &&
    /^[a-f0-9]{40}$/.test(run.head_sha)
  )
}

export function eligiblePull(pull, run) {
  return (
    pull.state === 'open' &&
    pull.head.repo?.id === repositoryId &&
    pull.base.repo?.id === repositoryId &&
    pull.base.ref === 'main' &&
    pull.head.sha === run.head_sha &&
    pull.labels.some(({ name }) => name === 'practice')
  )
}

async function github(path, accept = 'application/vnd.github+json') {
  const response = await fetch(
    `https://api.github.com/repos/${repository}/${path}`,
    {
      headers: {
        Accept: accept,
        Authorization: `Bearer ${process.env.GH_TOKEN}`,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    },
  )
  if (!response.ok && response.status !== 302) {
    throw new Error(
      `Could not check the practice source with GitHub (HTTP ${response.status}).`,
    )
  }
  return response
}

async function pullsFor(run) {
  // workflow_run.pull_requests can be empty. The API query and the head SHA
  // together tie the open PR to the exact branch revision that was built.
  const head = encodeURIComponent(`AgentLemon-dev:${run.head_branch}`)
  const pulls = await (
    await github(`pulls?state=open&base=main&head=${head}`)
  ).json()
  return pulls.filter((pull) => eligiblePull(pull, run))
}

async function currentSource(run) {
  if (!eligibleRun(run) || run.conclusion !== 'success') return null
  const pulls = await pullsFor(run)
  if (pulls.length !== 1) return null

  const area = `actions/workflows/${run.workflow_id}/runs?event=pull_request&per_page=100`
  const { workflow_runs: runs } = await (await github(area)).json()
  for (const newer of runs) {
    if (newer.run_number <= run.run_number || !eligibleRun(newer)) continue
    if (!(await pullsFor(newer)).length) continue
    const { jobs } = await (
      await github(`actions/runs/${newer.id}/jobs`)
    ).json()
    if (
      !jobs.length ||
      jobs.some(
        (job) =>
          job.name === jobName &&
          !['skipped', 'cancelled'].includes(job.conclusion),
      )
    ) {
      return null
    }
  }
  return pulls[0].number
}

async function checkQuota() {
  // Count prior attempts that reached Firebase, including failures and reruns.
  // The publisher job is serialized, so this check and the reservation step
  // immediately after it cannot race another publisher.
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const workflow = 'actions/workflows/practice-site.yml'
  const { workflow_runs: runs, total_count: count } = await (
    await github(
      `${workflow}/runs?event=workflow_run&per_page=100&created=${encodeURIComponent(`>=${cutoff}`)}`,
    )
  ).json()
  if (count > runs.length)
    throw new Error('Too many practice workflow runs. Try again tomorrow.')
  let attempts = 0
  for (const run of runs) {
    const { jobs, total_count: count } = await (
      await github(`actions/runs/${run.id}/jobs?filter=all&per_page=100`)
    ).json()
    if (count > jobs.length)
      throw new Error(
        'Too many practice workflow attempts. Try again tomorrow.',
      )
    for (const job of jobs) {
      for (const step of job.steps ?? []) {
        if (
          step.name === 'Apply practice rules and reset data' &&
          step.conclusion !== 'skipped' &&
          step.started_at >= cutoff
        )
          attempts++
      }
    }
    if (attempts >= 8)
      throw new Error(
        'The practice site reached its eight releases per 24 hours. Try again later.',
      )
  }
}

async function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
  if (process.argv[2] === 'quota') return checkQuota()
  const run = event.workflow_run
  const pull = await currentSource(run)
  if (!pull) return

  if (process.argv[2] === 'check') {
    appendFileSync(process.env.GITHUB_OUTPUT, `current=true\n`)
    return
  }

  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `pull=${pull}\nsha=${run.head_sha}\n`,
  )
  const { artifacts } = await (
    await github(
      `actions/runs/${run.id}/artifacts?name=practice-site-${run.run_attempt}`,
    )
  ).json()
  if (
    artifacts.length !== 1 ||
    artifacts[0].expired ||
    artifacts[0].size_in_bytes > 16 * 1024 * 1024
  ) {
    throw new Error('Missing, expired or oversized practice artifact.')
  }

  const link = await github(`actions/artifacts/${artifacts[0].id}/zip`)
  const location = link.headers.get('location')
  if (!location || new URL(location).protocol !== 'https:')
    throw new Error('Missing practice artifact download.')
  const file = await fetch(location, { signal: AbortSignal.timeout(30_000) })
  if (!file.ok) throw new Error('Could not download the practice artifact.')
  const bytes = Buffer.from(await file.arrayBuffer())
  if (bytes.length > 16 * 1024 * 1024)
    throw new Error('Practice artifact download exceeded its size limit.')
  writeFileSync('practice-artifact.zip', bytes, { flag: 'wx' })
}

if (import.meta.main) await main()
