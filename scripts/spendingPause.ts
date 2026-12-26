// Spending pause (README section 4). The billing limiter writes the Firestore
// record config/spending with a true/false field `paused` when the month's
// spending reaches the pause level. While it is true, the AI review jobs wait.
// No record, or any other value, means not paused. Reports hiding items and the
// hourly export never call this. Browsers cannot read the record: the rules
// keep every config/* document closed.
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export const SPENDING_DOC = 'config/spending'

/** Only a real `true` pauses. A missing record or a wrong type does not. */
export function isPaused(data: Record<string, unknown> | undefined): boolean {
  return data?.paused === true
}

async function main() {
  const { applicationDefault, initializeApp } =
    await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const projectId = process.env.GOOGLE_CLOUD_PROJECT
  if (!projectId) throw new Error('GOOGLE_CLOUD_PROJECT missing')
  const db = getFirestore(
    initializeApp({ credential: applicationDefault(), projectId }),
  )
  let paused = false
  try {
    paused = isPaused((await db.doc(SPENDING_DOC).get()).data())
  } catch (error) {
    // A failed read must not stop moderation: the review jobs use a free quota.
    console.log(
      `::warning::Could not read ${SPENDING_DOC}, running as not paused: ${error instanceof Error ? error.message : String(error)}`,
    )
  }
  if (paused)
    console.log(
      '::warning::Spending is paused (config/spending). AI review and stack name screening wait.',
    )
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `paused=${paused}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
