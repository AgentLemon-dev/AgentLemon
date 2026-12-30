// Keeps the sign-in side of a freeze in step with `frozen_accounts`
// (docs/ACCOUNT_FREEZE.md). The security rules already block some writes at
// once. This job covers the rest, run after each freeze or unfreeze and every 10 minutes:
//   - marks every frozen account with the custom claim `frozen`, disables its
//     sign-in and revokes its tokens;
//   - re-enables an account that carries the claim but is no longer frozen.
// Every step is safe to repeat, and a half-done one is finished by a later
// run: the claim goes on before the sign-in is disabled and comes off only
// after it is enabled again. Any failure fails the run. It never freezes
// anyone itself and never touches an admin account.
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { Firestore } from 'firebase-admin/firestore'
import type { Auth } from 'firebase-admin/auth'
import { readOfficial } from './officialAccount'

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
  // Account id to the time it was frozen. No limit: a frozen account left off
  // this list would be let back in by the second half.
  const frozen = new Map<string, number>(
    (await db.collection('frozen_accounts').get()).docs.map((doc) => [
      doc.id,
      doc.get('frozen_at')?.toMillis?.() ?? 0,
    ]),
  )
  // The official account is never locked out, whoever wrote the entry.
  const official = (await readOfficial(db))?.uid
  if (official && frozen.delete(official))
    log('Skipped: the official account cannot be frozen.')
  for (const [uid, frozenAt] of frozen) {
    try {
      if ((await db.doc(`admins/${uid}`).get()).exists) {
        log('Skipped: an admin account cannot be frozen.')
        continue
      }
      const user = await auth.getUser(uid)
      const claims = user.customClaims ?? {}
      // Done only if the tokens were also revoked since this freeze (the
      // service keeps that time in whole seconds).
      const revokedAt = Date.parse(user.tokensValidAfterTime ?? '')
      if (
        claims.frozen === true &&
        user.disabled &&
        revokedAt >= Math.floor(frozenAt / 1000) * 1000
      )
        continue
      if (claims.frozen !== true)
        await auth.setCustomUserClaims(uid, {
          ...claims,
          frozen: true,
          // Already off for another reason: unfreezing must leave it off.
          ...(user.disabled ? { frozen_was_disabled: true } : {}),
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
        const {
          frozen: _frozen,
          frozen_was_disabled: wasDisabled,
          ...rest
        } = user.customClaims
        void _frozen
        // Enable first: if this fails the mark stays and the next run retries.
        if (wasDisabled !== true)
          await auth.updateUser(user.uid, { disabled: false })
        await auth.setCustomUserClaims(user.uid, rest)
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
