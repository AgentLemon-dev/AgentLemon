import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseEnv } from 'node:util'

export function assertNoLiveFirebase(directory) {
  const env = parseEnv(readFileSync('.env.production', 'utf8'))
  const values = [env.VITE_FIREBASE_API_KEY, env.VITE_FIREBASE_APP_ID]
  if (values.some((value) => !value)) {
    throw new Error(
      'Missing the live Firebase values needed for the bundle check.',
    )
  }
  for (const file of readdirSync(directory, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (file.isSymbolicLink())
      throw new Error('A practice bundle cannot contain links.')
    if (!file.isFile()) continue
    const bytes = readFileSync(join(file.parentPath, file.name))
    if (values.some((value) => bytes.includes(value))) {
      throw new Error('The practice bundle contains live Firebase settings.')
    }
  }
}

if (import.meta.main) assertNoLiveFirebase(process.argv[2] ?? 'dist-practice')
