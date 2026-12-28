// Read-spike alert (docs/ACCOUNT_FREEZE.md). Runs on a schedule with the
// service account. It asks Google Cloud Monitoring how many documents the
// database served in each 10-minute slot over the last 7 days and decides
// whether the latest hour is far beyond normal. It only reports; it never
// freezes anyone and writes nothing to the database. The repository is public,
// so the output carries counts and times only, never an account or an address.
import { appendFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const SLOT_MINUTES = 10
const SLOTS_PER_HOUR = 60 / SLOT_MINUTES
const HISTORY_DAYS = 7
/** Reads in one hour below which nothing is ever reported. A free day is 50,000. */
export const DEFAULT_FLOOR = 50_000
/** How many times the busiest normal hour the latest hour must reach. */
export const DEFAULT_MULTIPLIER = 5

export interface Slot {
  /** Start of the 10-minute slot, ms since 1970 (UTC). */
  start: number
  reads: number
}

export interface Verdict {
  alert: boolean
  /** Reads in the latest 60 minutes of complete slots. */
  lastHour: number
  /** What a normal busy hour looks like (95th percentile of the last 7 days). */
  normal: number
  threshold: number
  reason: string
}

const slotMs = SLOT_MINUTES * 60_000

/**
 * The weekly backup reads the whole database (Mondays, 06:23 UTC start). Hours
 * that overlap this window are skipped so it does not raise a false alarm.
 */
export function inBackupWindow(ms: number): boolean {
  const d = new Date(ms)
  return d.getUTCDay() === 1 && d.getUTCHours() >= 6 && d.getUTCHours() <= 9
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!
}

/** Rolling-hour sums, one per slot, over slots that all exist (gaps count 0). */
function rollingHours(slots: Map<number, number>, from: number, to: number) {
  const sums: { end: number; reads: number }[] = []
  for (let end = from; end <= to; end += slotMs) {
    let reads = 0
    for (let i = 0; i < SLOTS_PER_HOUR; i += 1)
      reads += slots.get(end - i * slotMs) ?? 0
    sums.push({ end, reads })
  }
  return sums
}

export function decide(
  data: Slot[],
  now: number,
  options: { floor?: number; multiplier?: number } = {},
): Verdict {
  const floor = options.floor ?? DEFAULT_FLOOR
  const multiplier = options.multiplier ?? DEFAULT_MULTIPLIER
  const slots = new Map(data.map((s) => [s.start, s.reads]))
  // The newest slot may still be filling in, and Google reports a few minutes
  // late, so the latest complete slot is the one that ended 15+ minutes ago.
  const lastStart = Math.floor((now - 15 * 60_000) / slotMs) * slotMs - slotMs
  const firstStart = lastStart - HISTORY_DAYS * 86_400_000
  const hours = rollingHours(slots, firstStart + 5 * slotMs, lastStart)
  const latest = hours[hours.length - 1]
  const lastHour = latest?.reads ?? 0
  const history = hours
    .slice(0, -SLOTS_PER_HOUR)
    .filter(({ end }) => !inBackupWindow(end))
    .map(({ reads }) => reads)
  const normal = percentile(history, 0.95)
  const threshold = Math.max(floor, Math.ceil(normal * multiplier))
  const windowStart = lastStart - (SLOTS_PER_HOUR - 1) * slotMs
  const backup = inBackupWindow(windowStart) || inBackupWindow(lastStart)
  if (backup)
    return {
      alert: false,
      lastHour,
      normal,
      threshold,
      reason: 'The weekly backup is running, so this hour is skipped.',
    }
  return {
    alert: lastHour > threshold,
    lastHour,
    normal,
    threshold,
    reason:
      lastHour > threshold
        ? `${lastHour.toLocaleString('en-US')} reads in the last hour, above ${threshold.toLocaleString('en-US')}.`
        : 'Within the normal range.',
  }
}

/** Parses the Monitoring API answer into 10-minute slots. */
export function parseSeries(body: unknown): Slot[] {
  const series = (body as { timeSeries?: unknown[] }).timeSeries ?? []
  const totals = new Map<number, number>()
  for (const one of series) {
    const points =
      (
        one as {
          points?: {
            interval: { startTime: string }
            value: { int64Value?: string }
          }[]
        }
      ).points ?? []
    for (const point of points) {
      const start = Date.parse(point.interval.startTime)
      const reads = Number(point.value.int64Value ?? 0)
      if (Number.isFinite(start) && Number.isFinite(reads))
        totals.set(start, (totals.get(start) ?? 0) + reads)
    }
  }
  return [...totals].map(([start, reads]) => ({ start, reads }))
}

export async function fetchSlots(
  project: string,
  token: string,
  now: number,
  fetcher: typeof fetch = fetch,
  baseUrl = 'https://monitoring.googleapis.com',
): Promise<Slot[]> {
  const params = new URLSearchParams({
    filter: 'metric.type="firestore.googleapis.com/document/read_count"',
    'interval.startTime': new Date(
      now - HISTORY_DAYS * 86_400_000 - 3_600_000,
    ).toISOString(),
    'interval.endTime': new Date(now).toISOString(),
    'aggregation.alignmentPeriod': `${SLOT_MINUTES * 60}s`,
    'aggregation.perSeriesAligner': 'ALIGN_SUM',
    'aggregation.crossSeriesReducer': 'REDUCE_SUM',
    pageSize: '1500',
  })
  const response = await fetcher(
    `${baseUrl}/v3/projects/${project}/timeSeries?${params}`,
    {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    },
  )
  // Monitoring says 403 when the service account lacks the Viewer role.
  if (!response.ok) throw new Error(`Monitoring answered ${response.status}`)
  return parseSeries(await response.json())
}

export function issueBody(v: Verdict, when: Date): string {
  const n = (x: number) => x.toLocaleString('en-US')
  return [
    `Database reads are far above normal. Checked ${when.toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
    '',
    `- Last hour: **${n(v.lastHour)}** reads`,
    `- A normal busy hour: about ${n(v.normal)}`,
    `- This alert fires above ${n(v.threshold)}`,
    '',
    'Nothing has been frozen. A launch, a link going around, or someone testing can cause this too.',
    '',
    '1. Check whether you or Tommy were testing, or something was shared.',
    '2. To see which account, follow "Find the account" in `docs/ACCOUNT_FREEZE.md` (it runs in Cloud Shell, not here, so no account ids end up in public logs).',
    '3. To freeze one account: sign in as an admin, Review queue, Freeze tab.',
    '',
    'Close this issue when you have looked. While it is open the check adds a new comment at most every 6 hours.',
  ].join('\n')
}

async function main() {
  const project = process.env.GOOGLE_CLOUD_PROJECT
  if (!project) throw new Error('GOOGLE_CLOUD_PROJECT is not set')
  const { applicationDefault, initializeApp } =
    await import('firebase-admin/app')
  const app = initializeApp({
    credential: applicationDefault(),
    projectId: project,
  })
  const credential = app.options.credential
  const token = (await credential?.getAccessToken())?.access_token
  if (!token) throw new Error('No access token')
  const now = Date.now()
  const floor = Number(process.env.ABUSE_FLOOR) || DEFAULT_FLOOR
  const multiplier = Number(process.env.ABUSE_MULTIPLIER) || DEFAULT_MULTIPLIER
  const slots = await fetchSlots(project, token, now)
  const verdict = decide(slots, now, { floor, multiplier })
  console.log(
    `Reads in the last hour: ${verdict.lastHour}. Normal busy hour: ${verdict.normal}. Alert above: ${verdict.threshold}. ${verdict.reason}`,
  )
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `alert=${verdict.alert}\n`)
  if (verdict.alert && process.env.ISSUE_BODY_FILE)
    writeFileSync(
      process.env.ISSUE_BODY_FILE,
      issueBody(verdict, new Date(now)),
    )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    // A failed check is loud: a quiet watcher is the worst way to fail.
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  })
