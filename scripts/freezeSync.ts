// Keeps the sign-in side of a freeze in step with `frozen_accounts`
// (docs/ACCOUNT_FREEZE.md). The security rules already cut a frozen account off
// at once. This job covers what the rules cannot: publishing items sits at the
// rules' size limit, and a still-valid sign-in token could publish for up to an
// hour. So the job, run every few minutes with the service account:
//   - disables the sign-in of every frozen account and revokes its tokens,
//     and marks it with the custom claim `frozen: true` so it can find it again;
//   - re-enables an account that carries the claim but is no longer frozen.
// It never freezes anyone itself and never touches an admin account.
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { Firestore } from 'firebase-admin/firestore'
import type { Auth } from 'firebase-admin/auth'

export interface SyncResult {
  disabled: number
  enabled: number
  problems: string[]
}

const code = (error: unknown) =>
  typeof (error as { code?: unknown })?.code === 'string'
    ? (error as { code: string }).code
    : 'error'

export async function syncFreezes(
  db: Firestore,
  auth: Auth,
  options: { log?: (line: string) => void } = {},
): Promise<SyncResult> {
  const log = options.log ?? (() => {})
  const result: SyncResult = { disabled: 0, enabled: 0, problems: [] }
  const frozen = new Set(
    (await db.collection('frozen_accounts').limit(500).get()).docs.map(
      (doc) => doc.id,
    ),
  )
  for (const uid of frozen) {
    try {
      if ((await db.doc(`admins/${uid}`).get()).exists) {
        log('Skipped: an admin account cannot be frozen.')
        continue
      }
      const user = await auth.getUser(uid)
      if (user.disabled && user.customClaims?.frozen === true) continue
      await auth.setCustomUserClaims(uid, {
        ...user.customClaims,
        frozen: true,
      })
      await auth.updateUser(uid, { disabled: true })
      await auth.revokeRefreshTokens(uid)
      result.disabled += 1
    } catch (error) {
      // An id with no sign-in account has nothing to disable.
      if (code(error) !== 'auth/user-not-found')
        result.problems.push(`disable: ${code(error)}`)
    }
  }
  // Anyone marked by an earlier run who is no longer on the list is let back in.
  let pageToken: string | undefined
  do {
    const page = await auth.listUsers(1000, pageToken)
    for (const user of page.users) {
      if (user.customClaims?.frozen !== true || frozen.has(user.uid)) continue
      try {
        const { frozen: _gone, ...rest } = user.customClaims
        void _gone
        await auth.setCustomUserClaims(user.uid, rest)
        await auth.updateUser(user.uid, { disabled: false })
        result.enabled += 1
      } catch (error) {
        result.problems.push(`enable: ${code(error)}`)
      }
    }
    pageToken = page.pageToken
  } while (pageToken)
  log(
    `Freeze sync: ${result.disabled} disabled, ${result.enabled} enabled, ${result.problems.length} problems`,
  )
  return result
}

async function main() {
  const { applicationDefault, initializeApp } =
    await import('firebase-admin/app')
  const { getFirestore } = await import('firebase-admin/firestore')
  const { getAuth } = await import('firebase-admin/auth')
  const projectId = process.env.GOOGLE_CLOUD_PROJECT
  if (!projectId) throw new Error('GOOGLE_CLOUD_PROJECT is not set')
  const app = initializeApp({ credential: applicationDefault(), projectId })
  const result = await syncFreezes(getFirestore(app), getAuth(app), {
    log: console.log,
  })
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `changed=${result.disabled + result.enabled}\n`,
    )
  if (result.problems.length > 0) {
    console.error(result.problems.join('; '))
    process.exit(1)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error) => {
    console.error(code(error))
    process.exit(1)
  })
