import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { initializeApp } from 'firebase-admin/app'
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore'

const connectorDir = fileURLToPath(
  new URL('../packages/connector/', import.meta.url),
)

function putWorkerKey(key) {
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' }
  delete env.GOOGLE_APPLICATION_CREDENTIALS
  for (const name of ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID']) {
    env[name] = env[name]
      ?.split(/\r?\n/)
      .find((line) => line.trim())
      ?.trim()
    if (!env[name]) throw new Error('Cloudflare credentials are missing.')
  }
  const result = spawnSync(
    process.execPath,
    ['node_modules/wrangler/bin/wrangler.js', 'secret', 'put', 'BOT_CHECK_KEY'],
    {
      cwd: connectorDir,
      input: key,
      stdio: ['pipe', 'ignore', 'ignore'],
      timeout: 60_000,
      env,
    },
  )
  if (result.status !== 0) throw new Error('Could not save the Worker key.')
}

async function run(operation) {
  if (!['watch', 'on', 'off', 'count'].includes(operation))
    throw new Error('Unknown operation.')

  initializeApp()
  const db = getFirestore()
  const config = db.doc('config/bot_check')
  const status = db.doc('config/bot_check_status')
  let state = await config.get()
  const started = state.get('watch_started_at')

  if (operation === 'count') {
    if (!started) {
      console.log('Usernames created: 0\nUsernames that passed: 0')
      return
    }
    const [members, passed] = await Promise.all([
      db.collection('users').where('created_at', '>=', started).count().get(),
      db
        .collection('human_checks')
        .where('passed_at', '>=', started)
        .count()
        .get(),
    ])
    console.log(
      `Usernames created: ${members.data().count}\nUsernames that passed: ${passed.data().count}`,
    )
    return
  }

  if (operation === 'watch' && !state.get('key')) {
    // Keep an inactive copy in Firestore first. A failed or interrupted upload
    // can then retry with the same key, without enabling the check.
    await db.runTransaction(async (tx) => {
      const current = await tx.get(config)
      if (!current.get('key'))
        tx.set(
          config,
          { key: randomBytes(32).toString('hex'), mode: 'off' },
          { merge: true },
        )
    })
    state = await config.get()
  }
  if (operation === 'watch' && !state.get('watch_started_at'))
    putWorkerKey(state.get('key'))

  if (operation === 'on') {
    if (!started || !state.get('key'))
      throw new Error(
        'Start watch and wait for a successful person check first.',
      )
    const cutoff = Timestamp.fromMillis(
      Math.max(started.toMillis(), Date.now() - 7 * 86_400_000),
    )
    const recent = await db
      .collection('human_checks')
      .where('passed_at', '>=', cutoff)
      .count()
      .get()
    if (!recent.data().count)
      throw new Error(
        'Nobody has passed in the last seven days. Keep watching.',
      )
  }

  const batch = db.batch()
  if (operation !== 'off' || state.exists) {
    const data = { mode: operation }
    if (operation === 'watch' && !started)
      data.watch_started_at = FieldValue.serverTimestamp()
    batch.set(config, data, { merge: true })
  }
  batch.set(status, { mode: operation })
  await batch.commit()
  console.log(`Bot check mode: ${operation}`)
}

try {
  await run(process.argv[2])
} catch (error) {
  const readable = [
    'Unknown operation.',
    'Cloudflare credentials are missing.',
    'Could not save the Worker key.',
    'Start watch and wait for a successful person check first.',
    'Nobody has passed in the last seven days. Keep watching.',
  ]
  console.error(
    readable.includes(error.message)
      ? error.message
      : 'Bot check operation failed.',
  )
  process.exitCode = 1
}
